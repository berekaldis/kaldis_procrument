<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\Proforma;
use App\Models\ProformaRequest;
use App\Models\ProformaRequestSupplier;
use App\Models\Supplier;
use App\Models\TelegramSession;
use App\Services\AuditService;
use App\Services\ProformaIngestService;
use App\Services\TelegramMessages;
use App\Services\TelegramService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Str;

class TelegramWebhookController extends Controller
{
    public function __construct(
        private readonly TelegramService $telegram,
        private readonly ProformaIngestService $ingest,
        private readonly AuditService $audit,
    ) {}

    /**
     * Public inbound endpoint Telegram POSTs updates to. Protected by a
     * secret path segment plus (when Telegram sends it) the
     * X-Telegram-Bot-Api-Secret-Token header — both must match our
     * configured secret, so unauthenticated callers can't forge suppliers'
     * proforma submissions.
     */
    public function receive(Request $request, string $secret): JsonResponse
    {
        $expected = $this->telegram->webhookSecret();

        if (empty($expected) || ! hash_equals($expected, $secret)) {
            abort(404);
        }

        $header = $request->header('X-Telegram-Bot-Api-Secret-Token');
        if ($header !== null && ! hash_equals($expected, $header)) {
            abort(404);
        }

        try {
            if ($request->has('callback_query')) {
                $this->handleCallbackQuery($request->input('callback_query', []));
            } elseif ($request->has('message')) {
                $this->handleUpdate($request->input('message', []));
            }
        } catch (\Throwable $e) {
            // Always ack with 200 so Telegram doesn't hammer retries on our
            // bugs — the failure is logged for investigation instead.
            Log::error('Telegram webhook handling failed: '.$e->getMessage(), ['exception' => $e]);
        }

        return response()->json(['ok' => true]);
    }

    public function register(Request $request): JsonResponse
    {
        $request->validate(['url' => ['required', 'url']]);

        $secret = $this->telegram->webhookSecret();
        if (empty($secret)) {
            return response()->json(['error' => 'Set a webhook secret in Settings first.'], 422);
        }

        $webhookUrl = rtrim($request->input('url'), '/').'/api/telegram/webhook/'.$secret;
        $result = $this->telegram->setWebhook($webhookUrl, $secret);

        if (! $result['ok']) {
            return response()->json(['error' => $result['error'] ?? 'Failed to register webhook.'], 422);
        }

        $this->audit->log($request->user()->name, 'telegram', 'webhook', 'registered', 'Registered Telegram webhook at '.$webhookUrl);

        return response()->json(['ok' => true, 'webhookUrl' => $webhookUrl]);
    }

    public function remove(Request $request): JsonResponse
    {
        $result = $this->telegram->deleteWebhook();

        if (! $result['ok']) {
            return response()->json(['error' => $result['error'] ?? 'Failed to remove webhook.'], 422);
        }

        $this->audit->log($request->user()->name, 'telegram', 'webhook', 'removed', 'Removed Telegram webhook.');

        return response()->json(['ok' => true]);
    }

    private function handleUpdate(array $message): void
    {
        $chatId = (string) ($message['chat']['id'] ?? '');
        $fromUsername = $message['from']['username'] ?? null;
        $text = trim((string) ($message['text'] ?? $message['caption'] ?? ''));

        if ($chatId === '') {
            return;
        }

        $supplier = Supplier::where('telegram_chat_id', $chatId)->first();
        $session = TelegramSession::forChat($chatId);

        if ($supplier) {
            $this->handleLinkedMessage($supplier, $session, $message, $text);

            return;
        }

        $this->handleUnlinkedMessage($chatId, $fromUsername, $session, $text);
    }

    private function handleCallbackQuery(array $callbackQuery): void
    {
        $id = (string) ($callbackQuery['id'] ?? '');
        $data = (string) ($callbackQuery['data'] ?? '');
        $chatId = (string) ($callbackQuery['message']['chat']['id'] ?? $callbackQuery['from']['id'] ?? '');

        if ($chatId === '') {
            return;
        }

        if (str_starts_with($data, 'lang:')) {
            $lang = substr($data, 5);
            $lang = in_array($lang, ['en', 'am']) ? $lang : 'en';

            $supplier = Supplier::where('telegram_chat_id', $chatId)->first();
            if ($supplier) {
                $supplier->update(['language' => $lang]);
            }

            $session = TelegramSession::forChat($chatId);
            $session->clearPending();

            $confirmText = TelegramMessages::get('language_changed', $lang);
            $this->telegram->answerCallbackQuery($id, $confirmText);

            if ($supplier) {
                $welcome = TelegramMessages::get('welcome_linked', $lang, ['name' => $supplier->legal_name]);
            } else {
                $welcome = TelegramMessages::get('welcome_unlinked', $lang, ['chat_id' => $chatId]);
            }

            $this->telegram->sendRaw($chatId, "✅ <b>{$confirmText}</b>\n\n{$welcome}");

            return;
        }

        $this->telegram->answerCallbackQuery($id);
    }

    private function handleUnlinkedMessage(string $chatId, ?string $username, TelegramSession $session, string $text): void
    {
        $lower = strtolower(trim($text));

        if ($lower === '/language' || $lower === '/lang') {
            $this->sendInlineLanguagePicker($chatId);

            return;
        }

        $newLang = TelegramMessages::resolveLanguageChoice($text);
        if ($newLang !== null) {
            $session->clearPending();
            $confirm = TelegramMessages::get('language_changed', $newLang);
            $msg = TelegramMessages::get('welcome_unlinked', $newLang, ['chat_id' => $chatId]);
            $this->telegram->sendRaw($chatId, "✅ <b>{$confirm}</b>\n\n{$msg}", removeKeyboard: true);

            return;
        }

        // On /start or any unlinked text: send welcome message with Chat ID and inline language buttons
        $msg = TelegramMessages::get('welcome_unlinked', 'en', ['chat_id' => $chatId]);
        $this->sendWelcomeWithInlineLang($chatId, $msg);
    }

    private function handleLinkedMessage(Supplier $supplier, TelegramSession $session, array $message, string $text): void
    {
        $lang = $supplier->language ?: 'en';
        $chatId = $supplier->telegram_chat_id;
        $lower = strtolower(trim($text));

        // 1. If user is currently choosing between multiple open proforma requests, handle choice first!
        if ($session->pending_action === 'select_request') {
            $this->handleRequestSelection($supplier, $session, $text, $lang);

            return;
        }

        // 2. Start command
        if ($lower === '/start') {
            $msg = TelegramMessages::get('welcome_linked', $lang, ['name' => $supplier->legal_name]);
            $this->sendWelcomeWithInlineLang($chatId, $msg);

            return;
        }

        // 3. Language command
        if ($lower === '/language' || $lower === '/lang') {
            $this->sendInlineLanguagePicker($chatId);

            return;
        }

        // 4. Explicit language word
        $newLang = TelegramMessages::resolveLanguageChoice($text);
        if ($newLang !== null) {
            $supplier->update(['language' => $newLang]);
            $session->clearPending();
            $confirm = TelegramMessages::get('language_changed', $newLang);
            $welcome = TelegramMessages::get('welcome_linked', $newLang, ['name' => $supplier->legal_name]);
            $this->telegram->sendRaw($chatId, "✅ <b>{$confirm}</b>\n\n{$welcome}", removeKeyboard: true);

            return;
        }

        // 5. Proforma quotation submission
        $this->handleProformaSubmission($supplier, $session, $message, $text, $lang);
    }

    private function sendWelcomeWithInlineLang(string $chatId, string $message): void
    {
        $inlineKeyboard = [
            [
                ['text' => 'English 🇬🇧', 'callback_data' => 'lang:en'],
                ['text' => 'አማርኛ 🇪🇹', 'callback_data' => 'lang:am'],
            ],
        ];
        $this->telegram->sendWithInlineKeyboard($chatId, $message, $inlineKeyboard);
    }

    private function sendInlineLanguagePicker(string $chatId): void
    {
        $inlineKeyboard = [
            [
                ['text' => 'English 🇬🇧', 'callback_data' => 'lang:en'],
                ['text' => 'አማርኛ 🇪🇹', 'callback_data' => 'lang:am'],
            ],
        ];
        $prompt = "🌐 Select Language / ቋንቋ ይምረጡ:";
        $this->telegram->sendWithInlineKeyboard($chatId, $prompt, $inlineKeyboard);
    }

    private function handleProformaSubmission(Supplier $supplier, TelegramSession $session, array $message, string $text, string $lang): void
    {
        if ($text === '' && empty($message['document']) && empty($message['photo'])) {
            return;
        }

        $hasAttachment = ! empty($message['document']) || ! empty($message['photo']);

        $candidates = ProformaRequestSupplier::with('request')
            ->where('supplier_id', $supplier->id)
            ->where('status', 'notified')
            ->get()
            ->filter(fn ($rs) => $rs->request !== null && ! in_array($rs->request->status, ['closed', 'cancelled'], true))
            ->values();

        // Fallback: if the supplier already sent an earlier message (e.g. greeting/name)
        // and is now attaching their PDF/Word/photo or sending prices for an open RFQ,
        // match open invited requests instead of rejecting the file.
        if ($candidates->isEmpty()) {
            $candidates = ProformaRequestSupplier::with('request')
                ->where('supplier_id', $supplier->id)
                ->where('status', 'responded')
                ->get()
                ->filter(fn ($rs) => $rs->request !== null && in_array($rs->request->status, ['sent', 'partially_received', 'received'], true))
                ->sortByDesc('updated_at')
                ->values();

            // If there are multiple open responded requests and the incoming message
            // only has plain text without an attachment, only allow follow-up when clear
            if ($candidates->count() > 1 && ! $hasAttachment) {
                $candidates = $candidates->take(1);
            }
        }

        if ($candidates->isEmpty()) {
            $this->telegram->sendRaw($supplier->telegram_chat_id, TelegramMessages::get('no_open_request', $lang));

            return;
        }

        if ($candidates->count() === 1) {
            $this->ingestSubmission($supplier, $candidates->first()->request, $message, $text, $lang);

            return;
        }

        // Ambiguous — cache the submission and ask which open request it's for.
        $lines = [TelegramMessages::get('choose_request_header', $lang)];
        $ids = [];
        foreach ($candidates as $i => $rs) {
            $lines[] = ($i + 1).") {$rs->request->reference_no} — {$rs->request->title}";
            $ids[] = $rs->request->id;
        }

        $session->update([
            'pending_action' => 'select_request',
            'pending_payload' => [
                'request_ids' => $ids,
                'text' => $text,
                'document' => $message['document'] ?? null,
                'photo' => $message['photo'] ?? null,
                'message_id' => $message['message_id'] ?? null,
            ],
        ]);

        $this->telegram->sendRaw($supplier->telegram_chat_id, implode("\n", $lines));
    }

    private function handleRequestSelection(Supplier $supplier, TelegramSession $session, string $text, string $lang): void
    {
        if (strtolower(trim($text)) === '/cancel') {
            $session->clearPending();
            $this->telegram->sendRaw($supplier->telegram_chat_id, TelegramMessages::get('selection_cancelled', $lang));

            return;
        }

        $payload = $session->pending_payload ?? [];
        $ids = $payload['request_ids'] ?? [];
        $trimmed = trim($text);
        $index = ((int) $trimmed) - 1;

        if (! ctype_digit($trimmed) || $index < 0 || $index >= count($ids)) {
            $this->telegram->sendRaw($supplier->telegram_chat_id, TelegramMessages::get('invalid_selection', $lang));

            return;
        }

        $pr = ProformaRequest::find($ids[$index]);
        $session->clearPending();

        if (! $pr) {
            $this->telegram->sendRaw($supplier->telegram_chat_id, TelegramMessages::get('no_open_request', $lang));

            return;
        }

        $reconstructed = [
            'message_id' => $payload['message_id'] ?? null,
            'document' => $payload['document'] ?? null,
            'photo' => $payload['photo'] ?? null,
        ];

        $this->ingestSubmission($supplier, $pr, $reconstructed, $payload['text'] ?? '', $lang);
    }

    private function extractPricedItems(ProformaRequest $pr, string $text): array
    {
        $pr->loadMissing('items');
        $reqItems = $pr->items;
        if (! $reqItems || $reqItems->isEmpty()) {
            return ['items' => [], 'total_amount' => null];
        }

        $parsedPrices = [];

        // Pattern 1: Explicit line numbers (e.g. "1: 450", "2: 120", "1 - 450", "1=450", "Item 1: 450")
        preg_match_all('/(?:item\s*)?(\d+)[\s:=\-]+([0-9]+(?:\.[0-9]{1,2})?)/i', $text, $matches, PREG_SET_ORDER);
        if (! empty($matches)) {
            foreach ($matches as $m) {
                $lineNum = (int) $m[1];
                $price = (float) $m[2];
                if ($lineNum >= 1 && $lineNum <= $reqItems->count()) {
                    $parsedPrices[$lineNum - 1] = $price;
                }
            }
        }

        // Pattern 2: If no explicit line numbers matched, extract numeric values separated by commas, spaces, or lines
        if (empty($parsedPrices)) {
            preg_match_all('/(?:ETB\s*)?([0-9]+(?:\.[0-9]{1,2})?)(?:\s*ETB)?/i', $text, $numMatches);
            if (! empty($numMatches[1])) {
                $numbers = array_map('floatval', $numMatches[1]);
                if (count($numbers) === $reqItems->count()) {
                    foreach ($numbers as $idx => $val) {
                        $parsedPrices[$idx] = $val;
                    }
                }
            }
        }

        if (empty($parsedPrices)) {
            return ['items' => [], 'total_amount' => null];
        }

        $itemsList = [];
        $totalAmount = 0.0;

        foreach ($reqItems->values() as $idx => $reqItem) {
            $unitPrice = $parsedPrices[$idx] ?? 0.0;
            $qty = (float) $reqItem->quantity;
            $lineTotal = $qty * $unitPrice;
            $totalAmount += $lineTotal;

            $itemsList[] = [
                'itemName' => $reqItem->item_name,
                'description' => $reqItem->description,
                'quantity' => $qty,
                'unit' => $reqItem->unit,
                'unitPrice' => $unitPrice,
                'totalPrice' => $lineTotal,
            ];
        }

        return [
            'items' => $itemsList,
            'total_amount' => $totalAmount > 0 ? $totalAmount : null,
        ];
    }

    private function ingestSubmission(Supplier $supplier, ProformaRequest $pr, array $message, string $text, string $lang): void
    {
        $filePath = null;
        $fileName = null;
        $fileType = null;

        $document = $message['document'] ?? null;
        $photos = $message['photo'] ?? null;

        if ($document) {
            $download = $this->telegram->downloadFile(
                $document['file_id'],
                $document['file_name'] ?? null,
                $document['mime_type'] ?? null,
            );
            [$filePath, $fileName, $fileType] = $this->persistDownload($download, 'pdf');
        } elseif (is_array($photos) && count($photos) > 0) {
            $largest = end($photos);
            $download = $this->telegram->downloadFile($largest['file_id'], null, 'image/jpeg');
            [$filePath, $fileName, $fileType] = $this->persistDownload($download, 'jpg');
        }

        $extracted = $this->extractPricedItems($pr, $text);

        // If this supplier already sent a text-only proforma (no file) for this request
        // and is now sending an attachment or priced line items, attach directly onto it.
        $existingIncomplete = Proforma::where('request_id', $pr->id)
            ->where('supplier_id', $supplier->id)
            ->whereNull('file_path')
            ->orderByDesc('id')
            ->first();

        if ($existingIncomplete && ($filePath !== null || (empty($existingIncomplete->items) && ! empty($extracted['items'])))) {
            $updates = [
                'received_at' => now(),
            ];
            if ($filePath !== null) {
                $updates['file_path'] = $filePath;
                $updates['file_name'] = $fileName;
                $updates['file_type'] = $fileType;
            }
            if ($text !== '') {
                $updates['message'] = trim(($existingIncomplete->message ? $existingIncomplete->message."\n" : '').$text);
            }
            if (! empty($extracted['items'])) {
                $updates['items'] = $extracted['items'];
                $updates['total_amount'] = $extracted['total_amount'];
            }
            $existingIncomplete->update($updates);
            $proforma = $existingIncomplete->fresh();
        } else {
            $attributes = [
                'reference_no' => 'TG-'.strtoupper(substr(md5(uniqid('', true)), 0, 8)),
                'message' => $text !== '' ? $text : null,
                'file_path' => $filePath,
                'file_name' => $fileName,
                'file_type' => $fileType,
                'telegram_message_id' => (string) ($message['message_id'] ?? ''),
                'received_via' => 'telegram',
            ];

            if (! empty($extracted['items'])) {
                $attributes['items'] = $extracted['items'];
                $attributes['total_amount'] = $extracted['total_amount'];
            }

            $proforma = $this->ingest->receive($pr, $supplier, $attributes, $supplier->legal_name.' (via Telegram)');
        }

        if (! empty($extracted['items']) && $extracted['total_amount'] > 0) {
            $itemBreakdown = '';
            foreach ($extracted['items'] as $i => $item) {
                $num = $i + 1;
                $uPrice = number_format($item['unitPrice'], 2);
                $tPrice = number_format($item['totalPrice'], 2);
                $itemBreakdown .= "{$num}️⃣ <b>{$item['itemName']}</b> ({$item['quantity']} {$item['unit']}) × {$uPrice} ETB = <b>{$tPrice} ETB</b>\n";
            }

            $confirmText = "✅ <b>PROFORMA QUOTE RECEIVED & PRICED! / የፕሮፎርማ ዋጋ ገብቷል!</b>\n\n";
            $confirmText .= "<b>Ref / መለያ ቁጥር:</b> {$pr->reference_no}\n";
            $confirmText .= "<b>Title / ርዕስ:</b> {$pr->title}\n\n";
            $confirmText .= "💰 <b>Priced Line Items / የዋጋ ዝርዝር፦</b>\n{$itemBreakdown}\n";
            $confirmText .= "💵 <b>Total Amount / ጠቅላላ ዋጋ:</b> <b>".number_format($extracted['total_amount'], 2)." ETB</b>\n\n";
            $confirmText .= "🇪🇹 እናመሰግናለን! የፕሮፎርማ ዋጋዎ በግዢ ሥርዓት ውስጥ ተመዝግቧል።";

            $this->telegram->sendRaw($supplier->telegram_chat_id, $confirmText);
        } else {
            $this->telegram->sendRaw(
                $supplier->telegram_chat_id,
                TelegramMessages::get('received_confirmation', $lang, ['ref' => $pr->reference_no, 'title' => $pr->title]),
            );
        }

        Log::info('Telegram proforma received', ['proforma_id' => $proforma->id, 'supplier_id' => $supplier->id]);
    }

    /**
     * @return array{0: ?string, 1: ?string, 2: ?string} [filePath, fileName, fileType]
     */
    private function persistDownload(?array $download, string $fallbackExt): array
    {
        if (! $download) {
            return [null, null, null];
        }

        $original = $download['fileName'] ?: ('file.'.$fallbackExt);
        $stored = Str::random(12).'_'.preg_replace('/[^A-Za-z0-9._-]/', '_', $original);

        $dir = public_path('proformas');
        if (! is_dir($dir)) {
            mkdir($dir, 0755, true);
        }

        $dest = $dir.DIRECTORY_SEPARATOR.$stored;
        file_put_contents($dest, $download['contents']);
        @chmod($dest, 0644);

        $mime = $download['mimeType'];
        if (! $mime || $mime === 'application/octet-stream') {
            $ext = strtolower(pathinfo($original, PATHINFO_EXTENSION) ?: $fallbackExt);
            $mime = match ($ext) {
                'pdf' => 'application/pdf',
                'jpg', 'jpeg' => 'image/jpeg',
                'png' => 'image/png',
                'webp' => 'image/webp',
                'gif' => 'image/gif',
                'doc' => 'application/msword',
                'docx' => 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
                'xls' => 'application/vnd.ms-excel',
                'xlsx' => 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
                'csv' => 'text/csv',
                'txt' => 'text/plain',
                default => $mime ?: 'application/octet-stream',
            };
        }

        return ['proformas/'.$stored, $original, $mime];
    }
}
