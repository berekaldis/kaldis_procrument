<?php

namespace Tests\Feature;

use App\Models\Organization;
use App\Models\Proforma;
use App\Models\ProformaRequest;
use App\Models\ProformaRequestSupplier;
use App\Models\Supplier;
use App\Models\User;
use App\Services\TelegramService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Tests\TestCase;

class ProformaRequestApiTest extends TestCase
{
    use RefreshDatabase;

    private User $admin;
    private Supplier $supplier;

    protected function setUp(): void
    {
        parent::setUp();

        $org = Organization::create([
            'name' => "Kaldi's Coffee",
            'currency' => 'ETB',
        ]);

        $this->admin = User::create([
            'organization_id' => $org->id,
            'name' => 'Procurement Admin',
            'email' => 'admin@kaldicoffee.com',
            'password' => bcrypt('password'),
            'role' => 'admin',
        ]);

        $this->supplier = Supplier::create([
            'legal_name' => 'Sidama Green Coffee Exporters',
            'verification_status' => 'verified',
        ]);
    }

    public function test_can_create_proforma_request_with_items_and_suppliers(): void
    {
        $payload = [
            'title' => 'Grade 1 Washed Sidama Beans',
            'description' => 'Delivery to Addis central roastery warehouse',
            'paymentType' => 'credit',
            'creditPeriod' => 60,
            'items' => [
                [
                    'itemName' => 'Washed Sidama G1 60kg Sacks',
                    'description' => 'Moisture < 11.5%',
                    'quantity' => 100,
                    'unit' => 'sacks',
                ],
            ],
            'supplierIds' => [$this->supplier->id],
        ];

        $response = $this->actingAs($this->admin)->postJson('/api/proforma-requests', $payload);

        $response->assertStatus(201);
        $this->assertDatabaseHas('proforma_requests', [
            'title' => 'Grade 1 Washed Sidama Beans',
            'payment_type' => 'credit',
            'credit_period' => 60,
            'status' => 'draft',
        ]);
        $this->assertDatabaseHas('proforma_request_items', [
            'item_name' => 'Washed Sidama G1 60kg Sacks',
            'quantity' => 100,
        ]);
        $this->assertDatabaseHas('proforma_request_suppliers', [
            'supplier_id' => $this->supplier->id,
            'status' => 'pending',
        ]);
    }

    public function test_can_attach_proforma_file_manually_and_on_existing_proforma(): void
    {
        $pr = ProformaRequest::create([
            'organization_id' => $this->admin->organization_id,
            'reference_no' => 'PRF-2026-9001',
            'title' => 'Cleaning Materials',
            'requested_by' => 'Admin',
            'status' => 'partially_received',
        ]);

        $docx = UploadedFile::fake()->create('quote.docx', 120, 'application/octet-stream');

        $manual = $this->actingAs($this->admin)->post('/api/proformas/manual', [
            'supplierId' => $this->supplier->id,
            'requestId' => $pr->id,
            'totalAmount' => 14500,
            'file' => $docx,
        ], ['Accept' => 'application/json']);

        $manual->assertStatus(201);
        $manual->assertJsonFragment([
            'fileName' => 'quote.docx',
            'fileType' => 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
            'totalAmount' => 14500,
        ]);

        $proformaId = $manual->json('id');
        $storedPath1 = public_path($manual->json('filePath'));
        $this->assertFileExists($storedPath1);

        $pdf = UploadedFile::fake()->create('updated.pdf', 80, 'application/pdf');
        $replace = $this->actingAs($this->admin)->post("/api/proformas/{$proformaId}/attachment", [
            'file' => $pdf,
        ], ['Accept' => 'application/json']);

        $replace->assertOk();
        $replace->assertJsonFragment([
            'fileName' => 'updated.pdf',
            'fileType' => 'application/pdf',
        ]);

        $storedPath2 = public_path($replace->json('filePath'));
        $this->assertFileExists($storedPath2);

        @unlink($storedPath1);
        @unlink($storedPath2);
    }

    public function test_telegram_follow_up_attachment_attaches_to_previous_text_proforma(): void
    {
        $this->supplier->update([
            'telegram_chat_id' => '99887766',
            'language' => 'en',
        ]);

        $pr = ProformaRequest::create([
            'organization_id' => $this->admin->organization_id,
            'reference_no' => 'PRF-2026-9002',
            'title' => 'Cleaning Materials',
            'requested_by' => 'Admin',
            'status' => 'sent',
        ]);

        ProformaRequestSupplier::create([
            'request_id' => $pr->id,
            'supplier_id' => $this->supplier->id,
            'status' => 'notified',
            'notified_at' => now(),
        ]);

        $mockTg = $this->createMock(TelegramService::class);
        $mockTg->method('webhookSecret')->willReturn('secret123');
        $mockTg->method('sendRaw')->willReturn(true);
        $mockTg->method('downloadFile')->willReturn([
            'contents' => '%PDF-1.4 fake pdf bytes',
            'fileName' => 'dereje_quote.pdf',
            'mimeType' => 'application/octet-stream',
        ]);
        $this->app->instance(TelegramService::class, $mockTg);

        // 1. Supplier first sends plain name text
        $this->postJson('/api/telegram/webhook/secret123', [
            'message' => [
                'message_id' => 101,
                'chat' => ['id' => '99887766'],
                'text' => 'DEREJE WAKUMA',
            ],
        ])->assertOk();

        $proforma = Proforma::where('request_id', $pr->id)
            ->where('supplier_id', $this->supplier->id)
            ->firstOrFail();
        $this->assertNull($proforma->file_path);

        // 2. Supplier follows up by sending PDF attachment
        $this->postJson('/api/telegram/webhook/secret123', [
            'message' => [
                'message_id' => 102,
                'chat' => ['id' => '99887766'],
                'document' => [
                    'file_id' => 'file_abc',
                    'file_name' => 'dereje_quote.pdf',
                    'mime_type' => 'application/octet-stream',
                ],
            ],
        ])->assertOk();

        $proforma->refresh();
        $this->assertNotNull($proforma->file_path);
        $this->assertSame('dereje_quote.pdf', $proforma->file_name);
        $this->assertSame('application/pdf', $proforma->file_type);

        @unlink(public_path($proforma->file_path));
    }
}
