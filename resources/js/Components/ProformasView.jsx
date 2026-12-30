import { useEffect, useState, useCallback, useMemo } from "react";
import {
    Inbox,
    Search,
    FileText,
    Download,
    Eye,
    CheckCircle2,
    XCircle,
    Columns3,
    FileImage,
    File,
    Plus,
    X,
    Trophy,
    Printer,
    FileSpreadsheet,
    PhoneCall,
    Paperclip,
    LayoutGrid,
    List,
    Trash2,
    Upload,
    ExternalLink,
    FileType,
} from "lucide-react";
import { Spinner } from "./ui/spinner.jsx";
import { Card } from "./ui/card.jsx";
import { Button } from "./ui/button.jsx";
import { Input } from "./ui/input.jsx";
import { Textarea } from "./ui/textarea.jsx";
import { Label } from "./ui/label.jsx";
import { EmptyState } from "./ui/empty-state.jsx";
import {
    Dialog,
    DialogContent,
    DialogHeader,
    DialogTitle,
    DialogFooter,
    DialogDescription,
} from "./ui/dialog.jsx";
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from "./ui/select.jsx";
import { Pagination } from "./ui/pagination.jsx";
import { DateRangeFilter } from "./ui/date-range-filter.jsx";
import { api, apiPaged, userCan } from "../lib/procurement";
import {
    ProformaStatusBadge,
    ReceivedViaBadge,
    timeAgo,
    fmtDate,
} from "./bits";
import { useToast } from "../hooks/use-toast";
import { cn } from "../lib/utils";

function fmtMoney(n) {
    return Number(n || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export function ProformasView() {
    const [proformas, setProformas] = useState([]);
    const [meta, setMeta] = useState(null);
    const [page, setPage] = useState(1);
    const [suppliers, setSuppliers] = useState([]);
    const [loading, setLoading] = useState(true);
    const [q, setQ] = useState("");
    const [statusFilter, setStatusFilter] = useState("all");
    const [dateFrom, setDateFrom] = useState("");
    const [dateTo, setDateTo] = useState("");
    const [detail, setDetail] = useState(null);
    const [detailOpen, setDetailOpen] = useState(false);
    const [detailFull, setDetailFull] = useState(null);
    const [notes, setNotes] = useState("");
    const [itemsDraft, setItemsDraft] = useState([]);
    const [itemsFromRequest, setItemsFromRequest] = useState(false);
    const [savingItems, setSavingItems] = useState(false);
    const [uploadingFile, setUploadingFile] = useState(false);
    const [manualOpen, setManualOpen] = useState(false);
    const [compareIds, setCompareIds] = useState([]);
    const [compareOpen, setCompareOpen] = useState(false);
    const [viewMode, setViewMode] = useState("grid");
    const [user, setUser] = useState(null);
    const { toast } = useToast();

    useEffect(() => {
        api("/api/auth/me")
            .then((d) => setUser(d.user))
            .catch(() => {});
    }, []);

    const load = useCallback(async () => {
        setLoading(true);
        try {
            const params = new URLSearchParams();
            if (q) params.set("q", q);
            if (statusFilter !== "all") params.set("status", statusFilter);
            if (dateFrom) params.set("from", dateFrom);
            if (dateTo) params.set("to", dateTo);
            params.set("page", String(page));
            params.set("perPage", "12");
            const { data, meta: m } = await apiPaged(`/api/proformas?${params.toString()}`);
            setProformas(data);
            setMeta(m);
        } catch (e) {
            toast({ title: "Failed to load", description: e.message, variant: "destructive" });
        } finally {
            setLoading(false);
        }
    }, [q, statusFilter, dateFrom, dateTo, page, toast]);

    useEffect(() => {
        const t = setTimeout(load, 250);
        return () => clearTimeout(t);
    }, [load]);

    useEffect(() => {
        setPage(1);
    }, [q, statusFilter, dateFrom, dateTo]);

    useEffect(() => {
        api("/api/suppliers").then(setSuppliers).catch(() => {});
    }, []);

    useEffect(() => {
        api("/api/auth/me")
            .then((d) => setUser(d.user))
            .catch(() => {});
    }, []);

    const openDetail = async (p) => {
        setDetailOpen(true);
        setDetail(p);
        setDetailFull(null);
        setNotes("");
        setItemsDraft([]);
        setItemsFromRequest(false);
        try {
            const full = await api(`/api/proformas/${p.id}`);
            setDetailFull(full);
            setNotes(full.notes || "");
            if (full.items && full.items.length > 0) {
                setItemsDraft(full.items);
                setItemsFromRequest(false);
            } else if (full.request?.items && full.request.items.length > 0) {
                setItemsDraft(
                    full.request.items.map((ri) => ({
                        itemName: ri.itemName || "",
                        quantity: Number(ri.quantity) || 1,
                        unit: ri.unit || "pcs",
                        unitPrice: "",
                    }))
                );
                setItemsFromRequest(true);
            } else {
                setItemsDraft([]);
                setItemsFromRequest(false);
            }
        } catch {}
    };

    const setStatus = async (status) => {
        if (!detail) return;
        try {
            await api(`/api/proformas/${detail.id}`, {
                method: "PATCH",
                body: JSON.stringify({ status, notes }),
            });
            toast({
                title: "Proforma updated",
                description: `${detail.supplier.legalName} → ${status}`,
            });
            await load();
            const full = await api(`/api/proformas/${detail.id}`);
            setDetailFull(full);
            setDetail({ ...detail, status });
        } catch (e) {
            toast({ title: "Failed", description: e.message, variant: "destructive" });
        }
    };

    const saveNotes = async () => {
        if (!detail) return;
        try {
            await api(`/api/proformas/${detail.id}`, {
                method: "PATCH",
                body: JSON.stringify({ notes }),
            });
            toast({ title: "Notes saved" });
        } catch (e) {
            toast({ title: "Failed", description: e.message, variant: "destructive" });
        }
    };

    const savePricing = async () => {
        if (!detail) return;
        const cleaned = itemsDraft
            .filter((r) => r.itemName?.trim())
            .map((r) => ({
                itemName: r.itemName.trim(),
                quantity: Number(r.quantity) || 0,
                unit: r.unit || "pcs",
                unitPrice: Number(r.unitPrice) || 0,
            }));
        setSavingItems(true);
        try {
            const updated = await api(`/api/proformas/${detail.id}`, {
                method: "PATCH",
                body: JSON.stringify({ items: cleaned }),
            });
            setDetailFull(updated);
            setDetail((prev) => (prev ? { ...prev, ...updated } : prev));
            setItemsDraft(updated.items || []);
            setItemsFromRequest(false);
            toast({ title: "Pricing saved", description: `Total: ${fmtMoney(updated.totalAmount)} ${updated.currency || "ETB"}` });
            await load();
        } catch (e) {
            toast({ title: "Failed to save pricing", description: e.message, variant: "destructive" });
        } finally {
            setSavingItems(false);
        }
    };

    const uploadDetailAttachment = async (selectedFile) => {
        if (!detail || !selectedFile) return;
        setUploadingFile(true);
        try {
            const form = new FormData();
            form.append("file", selectedFile);
            const res = await fetch(`/api/proformas/${detail.id}/attachment`, {
                method: "POST",
                body: form,
                credentials: "same-origin",
                headers: { Accept: "application/json" },
            });
            if (!res.ok) {
                const j = await res.json().catch(() => ({}));
                throw new Error(j.error || j.message || `Upload failed (${res.status})`);
            }
            const updated = await res.json();
            setDetailFull(updated);
            setDetail((prev) => (prev ? { ...prev, ...updated } : prev));
            toast({ title: "Proforma file attached", description: updated.fileName });
            await load();
        } catch (e) {
            toast({ title: "Upload failed", description: e.message, variant: "destructive" });
        } finally {
            setUploadingFile(false);
        }
    };

    const toggleCompare = (id) => {
        setCompareIds((prev) => {
            if (prev.includes(id)) return prev.filter((x) => x !== id);
            if (prev.length >= 4) {
                toast({ title: "Max 4 proformas to compare", variant: "destructive" });
                return prev;
            }
            return [...prev, id];
        });
    };

    const compareProformas = compareIds
        .map((id) => proformas.find((p) => p.id === id))
        .filter(Boolean);

    return (
        <div className="space-y-4">
            {/* Toolbar */}
            <div className="flex flex-col sm:flex-row gap-3 sm:items-center">
                <div className="relative flex-1">
                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                    <Input
                        placeholder="Search by supplier, request…"
                        value={q}
                        onChange={(e) => setQ(e.target.value)}
                        className="pl-9"
                    />
                </div>
                <Select value={statusFilter} onValueChange={setStatusFilter}>
                    <SelectTrigger className="w-full sm:w-44">
                        <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                        <SelectItem value="all">All statuses</SelectItem>
                        <SelectItem value="received">Received</SelectItem>
                        <SelectItem value="reviewed">Reviewed</SelectItem>
                        <SelectItem value="accepted">Accepted</SelectItem>
                        <SelectItem value="rejected">Rejected</SelectItem>
                    </SelectContent>
                </Select>
                <DateRangeFilter from={dateFrom} to={dateTo} onFromChange={setDateFrom} onToChange={setDateTo} />
                
                {/* View Switcher: Grid vs List */}
                <div className="inline-flex items-center rounded-lg border border-border bg-muted/40 p-1 shrink-0">
                    <button
                        type="button"
                        onClick={() => setViewMode("grid")}
                        className={cn(
                            "inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-colors",
                            viewMode === "grid" ? "bg-card text-foreground shadow-sm font-semibold" : "text-muted-foreground hover:text-foreground"
                        )}
                        title="Grid View"
                    >
                        <LayoutGrid className="h-3.5 w-3.5" />
                        Grid
                    </button>
                    <button
                        type="button"
                        onClick={() => setViewMode("list")}
                        className={cn(
                            "inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-colors",
                            viewMode === "list" ? "bg-card text-foreground shadow-sm font-semibold" : "text-muted-foreground hover:text-foreground"
                        )}
                        title="List View"
                    >
                        <List className="h-3.5 w-3.5" />
                        List
                    </button>
                </div>

                {compareIds.length > 0 && (
                    <Button variant="outline" onClick={() => setCompareOpen(true)} className="shrink-0">
                        <Columns3 className="h-4 w-4 mr-1" />
                        Compare ({compareIds.length})
                    </Button>
                )}
                {userCan(user, "proformas.review") && (
                    <Button onClick={() => setManualOpen(true)} className="shrink-0">
                        <Upload className="h-4 w-4 mr-1.5" />
                        Attach / Log Proforma
                    </Button>
                )}
            </div>

            <div className="text-xs text-muted-foreground bg-muted/40 border rounded-md px-3 py-2 flex items-center gap-2">
                <Columns3 className="h-3.5 w-3.5 shrink-0" />
                <span>
                    Select up to 4 proformas and click <b>Compare</b> for a structured price comparison. Enter unit
                    prices per item in a proforma's detail panel to power the comparison table.
                </span>
            </div>

            {/* List */}
            {loading ? (
                <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                    {Array.from({ length: 6 }).map((_, i) => (
                        <Card key={i} className="h-40 animate-pulse bg-muted/40" />
                    ))}
                </div>
            ) : proformas.length === 0 ? (
                <Card>
                    <EmptyState
                        icon={Inbox}
                        title="No proformas yet"
                        description="Proformas submitted by suppliers via Telegram or attached manually will appear here."
                        action={
                            userCan(user, "proformas.review") && (
                                <Button onClick={() => setManualOpen(true)}>
                                    <Upload className="h-4 w-4 mr-1.5" />
                                    Attach / Log Proforma
                                </Button>
                            )
                        }
                    />
                </Card>
            ) : viewMode === "grid" ? (
                <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                    {proformas.map((p) => {
                        const inCompare = compareIds.includes(p.id);
                        return (
                            <Card
                                key={p.id}
                                className={cn(
                                    "p-5 hover:shadow-md transition-shadow flex flex-col relative",
                                    inCompare && "ring-2 ring-brand-500"
                                )}
                            >
                                <button
                                    className={cn(
                                        "absolute top-3 right-3 grid place-items-center h-6 w-6 rounded border transition-colors",
                                        inCompare
                                            ? "bg-brand-600 text-white border-brand-600"
                                            : "bg-card text-muted-foreground border-border hover:border-brand-300 hover:text-brand-600"
                                    )}
                                    onClick={(e) => {
                                        e.stopPropagation();
                                        toggleCompare(p.id);
                                    }}
                                    title="Add to comparison"
                                >
                                    <Columns3 className="h-3 w-3" />
                                </button>
                                <div
                                    className="flex-1 cursor-pointer"
                                    onClick={() => openDetail(p)}
                                >
                                    <div className="flex items-center gap-2 mb-2 pr-8">
                                        <ReceivedViaBadge via={p.receivedVia} />
                                        <ProformaStatusBadge status={p.status} />
                                    </div>
                                    <div className="flex items-start gap-3 mb-2">
                                        <div className="grid place-items-center h-10 w-10 rounded-md bg-gold-50 text-gold-700 dark:bg-gold-900/40 dark:text-gold-300 shrink-0">
                                            <FileIcon type={p.fileType} fileName={p.fileName} />
                                        </div>
                                        <div className="min-w-0 flex-1">
                                            <div className="font-medium text-sm truncate">{p.supplier.legalName}</div>
                                            <div className="text-xs text-muted-foreground truncate">
                                                {p.request.referenceNo} · {p.request.title}
                                            </div>
                                        </div>
                                    </div>
                                    {p.filePath && (
                                        <div className="inline-flex items-center gap-1.5 text-[11px] text-brand-700 dark:text-gold-300 bg-brand-50/70 dark:bg-gold-950/30 border border-brand-200/60 dark:border-gold-800/40 rounded px-2 py-0.5 mb-2 max-w-full">
                                            <Paperclip className="h-3 w-3 shrink-0" />
                                            <span className="truncate">{p.fileName || "Attached Proforma"}</span>
                                        </div>
                                    )}
                                    {p.totalAmount != null ? (
                                        <div className="text-sm font-semibold text-brand-700 dark:text-gold-300 tabular-nums">
                                            {fmtMoney(p.totalAmount)} {p.currency || "ETB"}
                                        </div>
                                    ) : p.message ? (
                                        <p className="text-xs text-muted-foreground line-clamp-2 mt-1 whitespace-pre-wrap">
                                            {p.message}
                                        </p>
                                    ) : null}
                                </div>
                                <div className="flex items-center justify-between mt-3 pt-3 border-t text-xs">
                                    <span className="text-muted-foreground">{timeAgo(p.receivedAt)}</span>
                                    <Button
                                        variant="ghost"
                                        size="sm"
                                        className="h-7 text-xs"
                                        onClick={() => openDetail(p)}
                                    >
                                        <Eye className="h-3.5 w-3.5 mr-1" />
                                        View
                                    </Button>
                                </div>
                            </Card>
                        );
                    })}
                </div>
            ) : (
                <Card className="overflow-hidden">
                    <div className="overflow-x-auto">
                        <table className="w-full text-xs">
                            <thead className="bg-muted/60 border-b border-border">
                                <tr className="text-left font-semibold text-muted-foreground uppercase tracking-wider">
                                    <th className="px-4 py-3">Supplier</th>
                                    <th className="px-4 py-3">Associated RFQ</th>
                                    <th className="px-4 py-3">Total Amount</th>
                                    <th className="px-4 py-3">Via</th>
                                    <th className="px-4 py-3">Status</th>
                                    <th className="px-4 py-3">Received</th>
                                    <th className="px-4 py-3 text-right">Actions</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-border">
                                {proformas.map((p) => {
                                    const inCompare = compareIds.includes(p.id);
                                    return (
                                        <tr
                                            key={p.id}
                                            onClick={() => openDetail(p)}
                                            className={cn(
                                                "hover:bg-accent/40 cursor-pointer transition-colors",
                                                inCompare && "bg-brand-50/50 dark:bg-brand-950/20"
                                            )}
                                        >
                                            <td className="px-4 py-3 font-medium text-foreground">
                                                {p.supplier.legalName}
                                            </td>
                                            <td className="px-4 py-3">
                                                <div className="font-mono text-[11px] font-semibold text-brand-700 dark:text-gold-400">
                                                    {p.request.referenceNo}
                                                </div>
                                                <div className="text-muted-foreground truncate max-w-[200px]">
                                                    {p.request.title}
                                                </div>
                                            </td>
                                            <td className="px-4 py-3 font-semibold text-foreground tabular-nums">
                                                {p.totalAmount != null
                                                    ? `${fmtMoney(p.totalAmount)} ${p.currency || "ETB"}`
                                                    : "—"}
                                            </td>
                                            <td className="px-4 py-3">
                                                <ReceivedViaBadge via={p.receivedVia} />
                                            </td>
                                            <td className="px-4 py-3">
                                                <ProformaStatusBadge status={p.status} />
                                            </td>
                                            <td className="px-4 py-3 text-muted-foreground">
                                                {timeAgo(p.receivedAt)}
                                            </td>
                                            <td className="px-4 py-3 text-right" onClick={(e) => e.stopPropagation()}>
                                                <div className="flex items-center justify-end gap-1">
                                                    <button
                                                        className={cn(
                                                            "px-2 py-1 text-[11px] rounded border transition-colors flex items-center gap-1",
                                                            inCompare
                                                                ? "bg-brand-600 text-white border-brand-600"
                                                                : "bg-card text-muted-foreground border-border hover:border-brand-300"
                                                        )}
                                                        onClick={() => toggleCompare(p.id)}
                                                    >
                                                        <Columns3 className="h-3 w-3" />
                                                        {inCompare ? "Compared" : "Compare"}
                                                    </button>
                                                    <Button
                                                        variant="ghost"
                                                        size="sm"
                                                        className="h-7 text-xs"
                                                        onClick={() => openDetail(p)}
                                                    >
                                                        View
                                                    </Button>
                                                </div>
                                            </td>
                                        </tr>
                                    );
                                })}
                            </tbody>
                        </table>
                    </div>
                </Card>
            )}
            <Pagination meta={meta} onPageChange={setPage} />

            {/* Detail dialog */}
            <Dialog open={detailOpen} onOpenChange={setDetailOpen}>
                <DialogContent className="max-w-4xl max-h-[90vh] overflow-y-auto p-6 sm:p-8">
                    {detail ? (
                        <>
                            <DialogHeader className="kaldi-no-print">
                                <div className="flex items-center justify-between gap-2 flex-wrap">
                                    <DialogTitle className="flex items-center gap-2 text-xl font-bold">
                                        <FileText className="h-5 w-5 text-brand-600 dark:text-gold-400" />
                                        <span>Proforma Quotation — {detail.supplier?.legalName}</span>
                                    </DialogTitle>
                                    <div className="flex items-center gap-1 kaldi-no-print">
                                        <Button
                                            variant="ghost"
                                            size="sm"
                                            className="h-7 text-xs px-2.5 text-muted-foreground hover:text-foreground"
                                            onClick={() => {
                                                document.body.classList.add("kaldi-printing");
                                                window.print();
                                                setTimeout(() => document.body.classList.remove("kaldi-printing"), 500);
                                            }}
                                        >
                                            <Printer className="h-3.5 w-3.5 mr-1" />
                                            Print
                                        </Button>
                                    </div>
                                </div>
                                <DialogDescription className="flex items-center gap-2 flex-wrap text-xs mt-1">
                                    <ReceivedViaBadge via={detail.receivedVia} />
                                    <ProformaStatusBadge status={detail.status} />
                                    <span className="text-xs text-muted-foreground">• Received {timeAgo(detail.receivedAt)}</span>
                                </DialogDescription>
                            </DialogHeader>

                            <div className="space-y-5 my-2 kaldi-print-area">
                                <div className="kaldi-print-only border-b-2 border-slate-900 pb-3 mb-4">
                                    <div className="flex items-center justify-between">
                                        <div>
                                            <div className="text-[10px] uppercase tracking-widest text-slate-500 font-bold">Official Procurement Record</div>
                                            <h1 className="text-xl font-black tracking-tight text-slate-900">KALDI'S COFFEE</h1>
                                            <p className="text-xs font-semibold text-slate-600">Proforma Quotation Record Sheet</p>
                                        </div>
                                        <div className="text-right">
                                            <div className="font-mono text-base font-bold text-slate-900">{detail.referenceNo || "QUOTE"}</div>
                                            <div className="text-xs text-slate-600">RFQ: <b className="font-mono">{detail.request?.referenceNo}</b></div>
                                            <div className="text-xs text-slate-500">Date: {new Date().toLocaleDateString()}</div>
                                        </div>
                                    </div>
                                    <div className="mt-2 pt-2 border-t border-slate-200 flex items-center justify-between text-xs">
                                        <span className="font-bold text-slate-900 text-sm">Supplier: {detail.supplier?.legalName}</span>
                                        <span className="text-slate-600">Status: <b className="font-semibold uppercase">{detail.status}</b></span>
                                    </div>
                                </div>
                                <Card className="p-4 bg-muted/30 border-muted">
                                    <div className="text-xs text-muted-foreground uppercase tracking-wide mb-1 font-semibold">
                                        Associated Request
                                    </div>
                                    <div className="font-mono text-sm font-bold text-brand-700 dark:text-gold-300">
                                        {detail.request?.referenceNo}
                                    </div>
                                    <div className="text-sm font-medium">{detail.request?.title}</div>
                                    <div className="text-xs text-muted-foreground mt-1">
                                        Deadline: {fmtDate(detail.request?.deadline)}
                                    </div>
                                </Card>

                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                    <Card className="p-3.5">
                                        <div className="text-xs text-muted-foreground uppercase tracking-wide mb-0.5">Supplier Details</div>
                                        <div className="text-sm font-semibold text-foreground">{detail.supplier?.legalName}</div>
                                        {detail.supplier?.tradeName && (
                                            <div className="text-xs text-muted-foreground">{detail.supplier?.tradeName}</div>
                                        )}
                                        {detail.supplier?.phone && (
                                            <div className="text-xs text-muted-foreground flex items-center gap-1 mt-1">
                                                <PhoneCall className="h-3 w-3" /> {detail.supplier?.phone}
                                            </div>
                                        )}
                                    </Card>
                                    <Card className="p-3.5">
                                        <div className="text-xs text-muted-foreground uppercase tracking-wide mb-0.5">Quotation Metadata</div>
                                        <div className="text-sm font-semibold text-foreground">
                                            Total: {detail.totalAmount != null ? `${fmtMoney(detail.totalAmount)} ${detail.currency || "ETB"}` : "Unpriced Document"}
                                        </div>
                                        <div className="text-xs text-muted-foreground mt-0.5">
                                            Received: {fmtDate(detail.receivedAt)}
                                        </div>
                                    </Card>
                                </div>

                                <div>
                                    <div className="flex items-center justify-between mb-2">
                                        <div className="flex items-center gap-2 flex-wrap">
                                            <span className="text-xs text-muted-foreground uppercase tracking-wide font-semibold">
                                                Priced Line Items
                                            </span>
                                            {itemsFromRequest && (
                                                <span className="text-[11px] px-2 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800/50">
                                                    Loaded from RFQ — enter prices & Save Pricing
                                                </span>
                                            )}
                                        </div>
                                        {userCan(user, "proformas.review") && (
                                            <div className="kaldi-no-print">
                                                <Button size="sm" variant="outline" className="h-7 text-xs" onClick={savePricing} disabled={savingItems}>
                                                    {savingItems && <Spinner className="h-3 w-3 mr-1" />}
                                                    Save Pricing
                                                </Button>
                                            </div>
                                        )}
                                    </div>
                                    <ItemRows
                                        rows={itemsDraft}
                                        setRows={setItemsDraft}
                                        requestItems={detailFull?.request?.items || []}
                                        disabled={!userCan(user, "proformas.review")}
                                        currency={detailFull?.currency || "ETB"}
                                    />
                                </div>

                                <div className="kaldi-no-print">
                                    <div className="flex items-center justify-between mb-2">
                                        <div className="text-xs text-muted-foreground uppercase tracking-wide font-semibold">
                                            Attachment Document (PDF, Word, Excel, Image)
                                        </div>
                                        {userCan(user, "proformas.review") && detail.filePath && (
                                            <label className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline cursor-pointer">
                                                {uploadingFile ? <Spinner className="h-3 w-3" /> : <Upload className="h-3 w-3" />}
                                                {uploadingFile ? "Uploading…" : "Replace File"}
                                                <input
                                                    type="file"
                                                    className="hidden"
                                                    disabled={uploadingFile}
                                                    onChange={(e) => {
                                                        const f = e.target.files?.[0];
                                                        if (f) uploadDetailAttachment(f);
                                                        e.target.value = "";
                                                    }}
                                                    accept=".pdf,.jpg,.jpeg,.png,.webp,.gif,.doc,.docx,.xls,.xlsx,.csv,.txt,.ppt,.pptx"
                                                />
                                            </label>
                                        )}
                                    </div>
                                    {detail.filePath ? (
                                        <AttachmentPreview
                                            filePath={detail.filePath}
                                            fileName={detail.fileName}
                                            fileType={detail.fileType}
                                        />
                                    ) : (
                                        <Card className="p-4 border-dashed">
                                            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                                                <div className="text-xs text-muted-foreground">
                                                    No file attached yet. Attach a PDF, Word (.doc/.docx), Excel, or photo from the supplier to view it here.
                                                </div>
                                                {userCan(user, "proformas.review") && (
                                                    <label className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-md bg-primary text-primary-foreground text-xs font-medium cursor-pointer hover:opacity-90 shrink-0">
                                                        {uploadingFile ? <Spinner className="h-3.5 w-3.5" /> : <Upload className="h-3.5 w-3.5" />}
                                                        {uploadingFile ? "Uploading…" : "Attach Proforma File"}
                                                        <input
                                                            type="file"
                                                            className="hidden"
                                                            disabled={uploadingFile}
                                                            onChange={(e) => {
                                                                const f = e.target.files?.[0];
                                                                if (f) uploadDetailAttachment(f);
                                                                e.target.value = "";
                                                            }}
                                                            accept=".pdf,.jpg,.jpeg,.png,.webp,.gif,.doc,.docx,.xls,.xlsx,.csv,.txt,.ppt,.pptx"
                                                        />
                                                    </label>
                                                )}
                                            </div>
                                        </Card>
                                    )}
                                </div>

                                {detail.message && (
                                    <div>
                                        <div className="text-xs text-muted-foreground uppercase tracking-wide mb-1 font-semibold">
                                            {detail.filePath ? "Supplier Caption / Message" : "Supplier Message"}
                                        </div>
                                        <Card className="p-3 bg-muted/30">
                                            <p className="text-sm whitespace-pre-wrap">{detail.message}</p>
                                        </Card>
                                    </div>
                                )}

                                <div className="kaldi-no-print">
                                    <Label className="text-xs font-medium mb-1.5 block">Internal Notes</Label>
                                    <Textarea
                                        value={notes}
                                        onChange={(e) => setNotes(e.target.value)}
                                        rows={3}
                                        placeholder="Add review notes…"
                                    />
                                    <Button size="sm" variant="outline" className="mt-2" onClick={saveNotes}>
                                        Save Notes
                                    </Button>
                                </div>

                                {userCan(user, "proformas.review") && (
                                    <div className="pt-3 border-t kaldi-no-print">
                                        <div className="text-xs text-muted-foreground uppercase tracking-wide mb-2 font-semibold">
                                            Update Status
                                        </div>
                                        <div className="grid grid-cols-3 gap-2">
                                            <Button
                                                variant={detail.status === "reviewed" ? "default" : "outline"}
                                                onClick={() => setStatus("reviewed")}
                                            >
                                                <Eye className="h-4 w-4 mr-1" />
                                                Reviewed
                                            </Button>
                                            <Button
                                                variant={detail.status === "accepted" ? "default" : "outline"}
                                                onClick={() => setStatus("accepted")}
                                                className={detail.status === "accepted" ? "bg-emerald-600 text-white hover:bg-emerald-700" : ""}
                                            >
                                                <CheckCircle2 className="h-4 w-4 mr-1" />
                                                Accept
                                            </Button>
                                            <Button
                                                variant={detail.status === "rejected" ? "default" : "outline"}
                                                onClick={() => setStatus("rejected")}
                                                className={cn(detail.status === "rejected" && "bg-rose-600 text-white hover:bg-rose-700")}
                                            >
                                                <XCircle className="h-4 w-4 mr-1" />
                                                Reject
                                            </Button>
                                        </div>
                                    </div>
                                )}

                                {/* Official Print Signatures Box */}
                                <div className="kaldi-print-only pt-8 mt-6 border-t-2 border-slate-300">
                                    <div className="grid grid-cols-2 gap-8 text-xs">
                                        <div>
                                            <div className="font-bold text-slate-800">Evaluated & Recorded By:</div>
                                            <div className="text-slate-600 mt-0.5">Procurement Department</div>
                                            <div className="mt-8 border-b border-slate-400"></div>
                                            <div className="text-[10px] text-slate-500 mt-1">Officer Signature & Date</div>
                                        </div>
                                        <div>
                                            <div className="font-bold text-slate-800">Review Decision:</div>
                                            <div className="text-slate-600 mt-0.5">Status: <span className="font-bold uppercase">{detail.status}</span></div>
                                            <div className="mt-8 border-b border-slate-400"></div>
                                            <div className="text-[10px] text-slate-500 mt-1">Approval Signature & Date</div>
                                        </div>
                                    </div>
                                </div>
                            </div>
                            <DialogFooter className="mt-4 flex items-center justify-between kaldi-no-print">
                                <div>
                                    {userCan(user, "proformas.delete") && (
                                        <Button
                                            variant="destructive"
                                            size="sm"
                                            onClick={async () => {
                                                if (window.confirm("Are you sure you want to delete this proforma quotation?")) {
                                                    try {
                                                        await api(`/api/proformas/${detail.id}`, { method: "DELETE" });
                                                        toast({ title: "Proforma deleted" });
                                                        setDetailOpen(false);
                                                        await load();
                                                    } catch (e) {
                                                        toast({ title: "Delete failed", description: e.message, variant: "destructive" });
                                                    }
                                                }
                                            }}
                                        >
                                            <Trash2 className="h-3.5 w-3.5 mr-1" />
                                            Delete Proforma
                                        </Button>
                                    )}
                                </div>
                                <Button variant="outline" onClick={() => setDetailOpen(false)}>
                                    Close
                                </Button>
                            </DialogFooter>
                        </>
                    ) : (
                        <div className="py-12 text-center text-sm text-muted-foreground">
                            <Spinner className="h-6 w-6 inline mr-2" />
                            Loading details…
                        </div>
                    )}
                </DialogContent>
            </Dialog>

            {/* Manual entry dialog */}
            <ManualEntryDialog
                open={manualOpen}
                onOpenChange={setManualOpen}
                suppliers={suppliers}
                onDone={() => {
                    setManualOpen(false);
                    load();
                }}
            />

            {/* Compare dialog */}
            <CompareDialog
                open={compareOpen}
                onOpenChange={setCompareOpen}
                proformas={compareProformas}
                onClear={() => setCompareIds([])}
                onReload={load}
                onView={(p) => {
                    setCompareOpen(false);
                    openDetail(p);
                }}
            />
        </div>
    );
}

function ItemRows({ rows, setRows, requestItems, disabled, currency = "ETB" }) {
    const addFromRequest = () => {
        const existingNames = new Set(rows.map((r) => r.itemName));
        const toAdd = (requestItems || [])
            .filter((ri) => !existingNames.has(ri.itemName))
            .map((ri) => ({ itemName: ri.itemName, quantity: Number(ri.quantity) || 1, unit: ri.unit || "pcs", unitPrice: 0 }));
        if (toAdd.length === 0) return;
        setRows([...rows, ...toAdd]);
    };
    const addBlank = () => setRows([...rows, { itemName: "", quantity: 1, unit: "pcs", unitPrice: 0 }]);
    const updateRow = (i, patch) => setRows(rows.map((r, idx) => (idx === i ? { ...r, ...patch } : r)));
    const removeRow = (i) => setRows(rows.filter((_, idx) => idx !== i));
    const total = rows.reduce((s, r) => s + (Number(r.quantity) || 0) * (Number(r.unitPrice) || 0), 0);

    if (disabled && rows.length === 0) {
        return <div className="text-xs text-muted-foreground italic">No structured pricing entered for this proforma.</div>;
    }

    return (
        <div className="space-y-2">
            <div className="border rounded-lg overflow-hidden overflow-x-auto">
                <table className="w-full text-xs min-w-[420px]">
                    <thead className="bg-muted/50">
                        <tr>
                            <th className="text-left px-2 py-1.5 font-medium">Item</th>
                            <th className="text-right px-2 py-1.5 font-medium w-14">Qty</th>
                            <th className="text-left px-2 py-1.5 font-medium w-16">Unit</th>
                            <th className="text-right px-2 py-1.5 font-medium w-24">Unit Price</th>
                            <th className="text-right px-2 py-1.5 font-medium w-24">Line Total</th>
                            {!disabled && <th className="w-7" />}
                        </tr>
                    </thead>
                    <tbody>
                        {rows.length === 0 && (
                            <tr>
                                <td colSpan={disabled ? 5 : 6} className="px-2 py-3 text-center text-muted-foreground">
                                    No items yet.
                                </td>
                            </tr>
                        )}
                        {rows.map((r, i) => (
                            <tr key={i} className="border-t border-border">
                                <td className="px-2 py-1">
                                    {disabled ? (
                                        r.itemName
                                    ) : (
                                        <input
                                            value={r.itemName}
                                            onChange={(e) => updateRow(i, { itemName: e.target.value })}
                                            className="w-full bg-transparent outline-none"
                                            placeholder="Item name"
                                        />
                                    )}
                                </td>
                                <td className="px-2 py-1 text-right">
                                    {disabled ? (
                                        r.quantity
                                    ) : (
                                        <input
                                            type="number"
                                            min="0"
                                            value={r.quantity ?? ""}
                                            onChange={(e) => updateRow(i, { quantity: e.target.value })}
                                            className="w-full bg-transparent outline-none text-right"
                                        />
                                    )}
                                </td>
                                <td className="px-2 py-1">
                                    {disabled ? (
                                        r.unit
                                    ) : (
                                        <input
                                            value={r.unit || ""}
                                            onChange={(e) => updateRow(i, { unit: e.target.value })}
                                            className="w-full bg-transparent outline-none"
                                        />
                                    )}
                                </td>
                                <td className="px-2 py-1 text-right">
                                    {disabled ? (
                                        fmtMoney(r.unitPrice)
                                    ) : (
                                        <input
                                            type="number"
                                            min="0"
                                            step="0.01"
                                            value={r.unitPrice ?? ""}
                                            onChange={(e) => updateRow(i, { unitPrice: e.target.value })}
                                            className="w-full bg-transparent outline-none text-right"
                                        />
                                    )}
                                </td>
                                <td className="px-2 py-1 text-right tabular-nums">
                                    {fmtMoney((Number(r.quantity) || 0) * (Number(r.unitPrice) || 0))}
                                </td>
                                {!disabled && (
                                    <td className="px-1 text-center">
                                        <button type="button" onClick={() => removeRow(i)} className="text-muted-foreground hover:text-destructive">
                                            <X className="h-3 w-3" />
                                        </button>
                                    </td>
                                )}
                            </tr>
                        ))}
                    </tbody>
                    {rows.length > 0 && (
                        <tfoot>
                            <tr className="border-t border-border bg-muted/30 font-medium">
                                <td colSpan={4} className="px-2 py-1.5 text-right">
                                    Total ({currency})
                                </td>
                                <td className="px-2 py-1.5 text-right tabular-nums">{fmtMoney(total)}</td>
                                {!disabled && <td />}
                            </tr>
                        </tfoot>
                    )}
                </table>
            </div>
            {!disabled && (
                <div className="flex gap-2 flex-wrap">
                    {requestItems?.length > 0 && (
                        <Button type="button" size="sm" variant="outline" className="h-7 text-xs" onClick={addFromRequest}>
                            <Plus className="h-3 w-3 mr-1" />
                            Add request items
                        </Button>
                    )}
                    <Button type="button" size="sm" variant="outline" className="h-7 text-xs" onClick={addBlank}>
                        <Plus className="h-3 w-3 mr-1" />
                        Add row
                    </Button>
                </div>
            )}
        </div>
    );
}

function getFileKind(type, fileName, filePath) {
    const mime = (type || "").toLowerCase();
    const name = (fileName || filePath || "").toLowerCase();
    const ext = name.includes(".") ? name.split(".").pop().split("?")[0] : "";

    if (mime.startsWith("image/") || ["jpg", "jpeg", "png", "webp", "gif", "bmp"].includes(ext)) {
        return { kind: "image", ext: ext || "img", label: "Image" };
    }
    if (mime === "application/pdf" || ext === "pdf") {
        return { kind: "pdf", ext: "pdf", label: "PDF Document" };
    }
    if (
        mime.includes("word") ||
        mime.includes("msword") ||
        ["doc", "docx"].includes(ext)
    ) {
        return { kind: "word", ext: ext || "docx", label: "Word Document" };
    }
    if (
        mime.includes("spreadsheet") ||
        mime.includes("excel") ||
        mime === "text/csv" ||
        ["xls", "xlsx", "csv"].includes(ext)
    ) {
        return { kind: "spreadsheet", ext: ext || "xlsx", label: ext === "csv" ? "CSV Sheet" : "Excel Spreadsheet" };
    }
    if (mime.includes("presentation") || mime.includes("powerpoint") || ["ppt", "pptx"].includes(ext)) {
        return { kind: "office", ext: ext || "pptx", label: "Presentation" };
    }
    if (mime === "text/plain" || ext === "txt") {
        return { kind: "text", ext: "txt", label: "Text Document" };
    }
    return { kind: "other", ext, label: type || "Document" };
}

function FileIcon({ type, fileName, large }) {
    const s = large ? "h-6 w-6" : "h-4 w-4";
    const { kind } = getFileKind(type, fileName);
    if (kind === "image") return <FileImage className={s} />;
    if (kind === "pdf") return <FileText className={s} />;
    if (kind === "spreadsheet") return <FileSpreadsheet className={s} />;
    if (kind === "word") return <FileType className={s} />;
    return <File className={s} />;
}

function AttachmentPreview({ filePath, fileName, fileType }) {
    const { kind, label } = getFileKind(fileType, fileName, filePath);
    const fileUrl = `/${filePath.replace(/^\/+/, "")}`;
    const [officeEngine, setOfficeEngine] = useState("office"); // 'office' | 'google'
    const [sheetData, setSheetData] = useState(null); // { sheets: [{ name, rows }] }
    const [textContent, setTextContent] = useState(null);
    const [previewError, setPreviewError] = useState(null);
    const [loadingPreview, setLoadingPreview] = useState(false);

    const absoluteUrl = useMemo(() => {
        if (typeof window === "undefined") return fileUrl;
        return new URL(fileUrl, window.location.origin).href;
    }, [fileUrl]);

    const isLocalhost = useMemo(() => {
        if (typeof window === "undefined") return false;
        return ["localhost", "127.0.0.1"].includes(window.location.hostname);
    }, []);

    useEffect(() => {
        let cancelled = false;
        setSheetData(null);
        setTextContent(null);
        setPreviewError(null);

        if (kind === "spreadsheet") {
            setLoadingPreview(true);
            (async () => {
                try {
                    const [res, XLSX] = await Promise.all([fetch(fileUrl), import("xlsx")]);
                    if (!res.ok) throw new Error(`HTTP ${res.status}`);
                    const buf = await res.arrayBuffer();
                    const wb = XLSX.read(buf, { type: "array" });
                    const sheets = wb.SheetNames.slice(0, 5).map((name) => ({
                        name,
                        rows: XLSX.utils.sheet_to_json(wb.Sheets[name], { header: 1, defval: "" }).slice(0, 100),
                    }));
                    if (!cancelled) setSheetData({ sheets, activeIdx: 0 });
                } catch (e) {
                    if (!cancelled) setPreviewError(e.message || "Could not preview spreadsheet");
                } finally {
                    if (!cancelled) setLoadingPreview(false);
                }
            })();
        } else if (kind === "text") {
            setLoadingPreview(true);
            fetch(fileUrl)
                .then((r) => {
                    if (!r.ok) throw new Error(`HTTP ${r.status}`);
                    return r.text();
                })
                .then((t) => {
                    if (!cancelled) setTextContent(t);
                })
                .catch((e) => {
                    if (!cancelled) setPreviewError(e.message || "Could not load text file");
                })
                .finally(() => {
                    if (!cancelled) setLoadingPreview(false);
                });
        }

        return () => {
            cancelled = true;
        };
    }, [fileUrl, kind]);

    const officeEmbedUrl =
        officeEngine === "google"
            ? `https://docs.google.com/gview?url=${encodeURIComponent(absoluteUrl)}&embedded=true`
            : `https://view.officeapps.live.com/op/embed.aspx?src=${encodeURIComponent(absoluteUrl)}`;

    return (
        <Card className="p-4">
            <div className="flex items-center gap-3 flex-wrap">
                <div className="grid place-items-center h-11 w-11 rounded-lg bg-gold-50 text-gold-700 dark:bg-gold-900/40 dark:text-gold-300 shrink-0">
                    <FileIcon type={fileType} fileName={fileName} large />
                </div>
                <div className="min-w-0 flex-1">
                    <div className="text-sm font-medium truncate">{fileName || "Attached Proforma"}</div>
                    <div className="text-xs text-muted-foreground">{label}</div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                    <a href={fileUrl} target="_blank" rel="noopener noreferrer">
                        <Button size="sm" variant="outline">
                            <ExternalLink className="h-3.5 w-3.5 mr-1" />
                            Open
                        </Button>
                    </a>
                    <a href={fileUrl} download={fileName || true}>
                        <Button size="sm" variant="outline">
                            <Download className="h-3.5 w-3.5 mr-1" />
                            Download
                        </Button>
                    </a>
                </div>
            </div>

            {kind === "image" && (
                <div className="mt-3 rounded-xl overflow-hidden border bg-muted/20">
                    <img
                        src={fileUrl}
                        alt={fileName || "proforma"}
                        className="w-full h-auto max-h-[520px] object-contain mx-auto"
                    />
                </div>
            )}

            {kind === "pdf" && (
                <div className="mt-3 rounded-xl overflow-hidden border h-[520px] bg-muted/20">
                    <iframe
                        src={fileUrl}
                        className="w-full h-full border-0"
                        title={fileName || "Proforma PDF"}
                    />
                </div>
            )}

            {(kind === "word" || kind === "office") && (
                <div className="mt-3 space-y-2">
                    {isLocalhost ? (
                        <div className="rounded-xl border bg-muted/20 p-4 text-xs text-muted-foreground">
                            Word/Office preview uses Microsoft Office Online on the live domain. Use <b>Open</b> or <b>Download</b> above when testing locally.
                        </div>
                    ) : (
                        <>
                            <div className="flex items-center justify-between text-[11px] text-muted-foreground px-1">
                                <span>Document Preview</span>
                                <div className="flex items-center gap-1">
                                    <span>Viewer:</span>
                                    <button
                                        type="button"
                                        onClick={() => setOfficeEngine("office")}
                                        className={cn(
                                            "px-2 py-0.5 rounded border text-[11px]",
                                            officeEngine === "office"
                                                ? "bg-primary text-primary-foreground border-primary"
                                                : "bg-background hover:bg-accent"
                                        )}
                                    >
                                        Microsoft Office
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => setOfficeEngine("google")}
                                        className={cn(
                                            "px-2 py-0.5 rounded border text-[11px]",
                                            officeEngine === "google"
                                                ? "bg-primary text-primary-foreground border-primary"
                                                : "bg-background hover:bg-accent"
                                        )}
                                    >
                                        Google Docs
                                    </button>
                                </div>
                            </div>
                            <div className="rounded-xl overflow-hidden border h-[520px] bg-white">
                                <iframe
                                    key={officeEmbedUrl}
                                    src={officeEmbedUrl}
                                    className="w-full h-full border-0"
                                    title={fileName || "Word Document Preview"}
                                />
                            </div>
                        </>
                    )}
                </div>
            )}

            {kind === "spreadsheet" && (
                <div className="mt-3">
                    {loadingPreview ? (
                        <div className="rounded-xl border p-6 text-center text-xs text-muted-foreground">
                            <Spinner className="h-4 w-4 inline mr-2" />
                            Loading spreadsheet preview…
                        </div>
                    ) : previewError ? (
                        <div className="rounded-xl border p-4 text-xs text-rose-600">{previewError}</div>
                    ) : sheetData?.sheets?.length > 0 ? (
                        <div className="rounded-xl border overflow-hidden bg-background">
                            {sheetData.sheets.length > 1 && (
                                <div className="flex gap-1 p-2 border-b bg-muted/30 overflow-x-auto">
                                    {sheetData.sheets.map((s, idx) => (
                                        <button
                                            key={s.name}
                                            type="button"
                                            onClick={() => setSheetData({ ...sheetData, activeIdx: idx })}
                                            className={cn(
                                                "px-2.5 py-1 rounded text-xs font-medium",
                                                sheetData.activeIdx === idx
                                                    ? "bg-primary text-primary-foreground"
                                                    : "bg-card text-muted-foreground hover:text-foreground border"
                                            )}
                                        >
                                            {s.name}
                                        </button>
                                    ))}
                                </div>
                            )}
                            <div className="max-h-96 overflow-auto">
                                <table className="w-full text-xs border-collapse">
                                    <tbody>
                                        {(sheetData.sheets[sheetData.activeIdx]?.rows || []).map((row, ri) => (
                                            <tr key={ri} className={ri === 0 ? "bg-muted/60 font-semibold" : "border-t border-border/50"}>
                                                {row.map((cell, ci) => (
                                                    <td key={ci} className="px-2.5 py-1.5 border-r border-border/40 whitespace-nowrap">
                                                        {String(cell ?? "")}
                                                    </td>
                                                ))}
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        </div>
                    ) : null}
                </div>
            )}

            {kind === "text" && (
                <div className="mt-3">
                    {loadingPreview ? (
                        <div className="rounded-xl border p-4 text-xs text-muted-foreground">Loading text preview…</div>
                    ) : previewError ? (
                        <div className="rounded-xl border p-4 text-xs text-rose-600">{previewError}</div>
                    ) : (
                        <pre className="rounded-xl border bg-muted/20 p-3 text-xs whitespace-pre-wrap max-h-96 overflow-auto font-mono">
                            {textContent}
                        </pre>
                    )}
                </div>
            )}
        </Card>
    );
}

function CompareDialog({ open, onOpenChange, proformas, onClear, onView, onReload }) {
    const [viewMode, setViewMode] = useState("unit"); // 'unit' | 'total'
    const [editingTotalId, setEditingTotalId] = useState(null);
    const [tempTotalVal, setTempTotalVal] = useState("");
    const [savingTotal, setSavingTotal] = useState(false);
    const { toast } = useToast();

    const saveTotal = async (proformaId) => {
        const num = parseFloat(tempTotalVal);
        if (isNaN(num) || num < 0) return;
        setSavingTotal(true);
        try {
            await api(`/api/proformas/${proformaId}`, {
                method: "PATCH",
                body: JSON.stringify({ total_amount: num }),
            });
            toast({ title: "Total amount saved" });
            setEditingTotalId(null);
            if (typeof onReload === "function") {
                onReload();
            }
        } catch (e) {
            toast({ title: "Failed to save total", description: e.message, variant: "destructive" });
        } finally {
            setSavingTotal(false);
        }
    };

    const itemNames = useMemo(() => {
        const seen = [];
        const set = new Set();
        for (const p of proformas) {
            for (const item of p.items || []) {
                if (item.itemName && !set.has(item.itemName)) {
                    set.add(item.itemName);
                    seen.push(item.itemName);
                }
            }
            for (const item of p.request?.items || []) {
                if (item.itemName && !set.has(item.itemName)) {
                    set.add(item.itemName);
                    seen.push(item.itemName);
                }
            }
        }
        return seen;
    }, [proformas]);

    const itemDetails = useMemo(() => {
        const map = {};
        for (const name of itemNames) {
            let sample = null;
            for (const p of proformas) {
                const found = (p.items || []).find((i) => i.itemName === name) ||
                    (p.request?.items || []).find((i) => i.itemName === name);
                if (found) {
                    sample = found;
                    break;
                }
            }
            map[name] = {
                quantity: sample?.quantity || 1,
                unit: sample?.unit || "pcs",
            };
        }
        return map;
    }, [itemNames, proformas]);

    const bestPricePerItem = useMemo(() => {
        const map = {};
        for (const name of itemNames) {
            let min = null;
            for (const p of proformas) {
                const item = (p.items || []).find((i) => i.itemName === name);
                if (item && item.unitPrice != null && (min === null || Number(item.unitPrice) < min)) {
                    min = Number(item.unitPrice);
                }
            }
            map[name] = min;
        }
        return map;
    }, [itemNames, proformas]);

    const averagePricePerItem = useMemo(() => {
        const map = {};
        for (const name of itemNames) {
            let sum = 0;
            let count = 0;
            for (const p of proformas) {
                const item = (p.items || []).find((i) => i.itemName === name);
                if (item && item.unitPrice != null) {
                    sum += Number(item.unitPrice);
                    count++;
                }
            }
            map[name] = count > 0 ? sum / count : 0;
        }
        return map;
    }, [itemNames, proformas]);

    const pricedProformas = useMemo(
        () => proformas.filter((p) => p.totalAmount != null && Number(p.totalAmount) > 0),
        [proformas]
    );

    const winner = useMemo(() => {
        if (!pricedProformas.length) return null;
        let best = pricedProformas[0];
        for (const p of pricedProformas) {
            if (Number(p.totalAmount) < Number(best.totalAmount)) {
                best = p;
            }
        }
        const avg =
            pricedProformas.reduce((s, p) => s + Number(p.totalAmount), 0) /
            pricedProformas.length;
        const savings = avg - Number(best.totalAmount);
        const savingsPercent = avg > 0 ? ((savings / avg) * 100).toFixed(1) : 0;

        return {
            proforma: best,
            savings: savings > 0 ? savings : 0,
            savingsPercent: savingsPercent > 0 ? savingsPercent : 0,
            otherCount: pricedProformas.length - 1,
        };
    }, [pricedProformas]);

    const exportCsv = () => {
        const header = ["Item", "Qty", "Unit", ...proformas.map((p) => p.supplier.legalName)];
        const lines = [header];
        for (const name of itemNames) {
            const details = itemDetails[name] || {};
            const row = [name, details.quantity || 1, details.unit || "pcs"];
            for (const p of proformas) {
                const item = (p.items || []).find((i) => i.itemName === name);
                if (item) {
                    const price = Number(item.unitPrice) || 0;
                    row.push(viewMode === "unit" ? price : price * (details.quantity || 1));
                } else {
                    row.push(p.filePath ? "Document Quote" : "");
                }
            }
            lines.push(row);
        }
        lines.push(["Total Cost", "", "", ...proformas.map((p) => (p.totalAmount != null ? p.totalAmount : ""))]);
        const csv = lines.map((row) => row.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(",")).join("\n");
        const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `proforma-comparison-${Date.now()}.csv`;
        a.click();
        URL.revokeObjectURL(url);
    };

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="max-w-7xl w-[95vw] max-h-[92vh] overflow-y-auto">
                <DialogHeader className="kaldi-no-print">
                    <DialogTitle className="flex items-center gap-2 text-xl">
                        <Columns3 className="h-5 w-5 text-brand-600 dark:text-gold-400" />
                        Proforma Side-by-Side Comparison
                    </DialogTitle>
                    <DialogDescription>
                        Comparing {proformas.length} proforma quotation{proformas.length === 1 ? "" : "s"} across line items, totals, and supplier terms.
                    </DialogDescription>
                </DialogHeader>

                {proformas.length === 0 ? (
                    <div className="py-12 text-center text-sm text-muted-foreground">
                        Select up to 4 proformas using the compare icon on each card to view side-by-side pricing.
                    </div>
                ) : (
                    <div className="kaldi-print-area space-y-6">
                        <div className="kaldi-print-only border-b-2 border-slate-900 pb-3 mb-4">
                            <div className="flex items-center justify-between">
                                <div>
                                    <div className="text-[10px] uppercase tracking-widest text-slate-500 font-bold">Official Evaluation Document</div>
                                    <h1 className="text-xl font-black tracking-tight text-slate-900">KALDI'S COFFEE PROCUREMENT</h1>
                                    <p className="text-xs font-semibold text-slate-600">Proforma Side-by-Side Evaluation & Comparison Matrix</p>
                                </div>
                                <div className="text-right">
                                    <div className="text-xs font-semibold text-slate-900">{proformas.length} Quotation(s) Evaluated</div>
                                    <div className="text-xs text-slate-500">Date: {new Date().toLocaleDateString()}</div>
                                </div>
                            </div>
                            {winner && (
                                <div className="mt-2 pt-2 border-t border-slate-200 text-xs">
                                    <span className="font-semibold text-slate-700">Recommended Winner (Best Value): </span>
                                    <b className="text-slate-900">{winner.proforma.supplier.legalName}</b>
                                    <span className="text-slate-600"> — Total Quoted: </span>
                                    <b className="font-mono text-slate-900">{fmtMoney(winner.proforma.totalAmount)} {winner.proforma.currency || "ETB"}</b>
                                </div>
                            )}
                        </div>
                        {/* Winner Recommendation Highlight Banner */}
                        {winner && (
                            <div className="rounded-xl border border-emerald-200 bg-gradient-to-r from-emerald-50/90 via-teal-50/50 to-emerald-50/80 p-4 dark:bg-emerald-950/40 dark:border-emerald-800/80 dark:from-emerald-950/40 dark:to-emerald-900/20 shadow-sm kaldi-no-print">
                                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                                    <div className="flex items-start gap-3">
                                        <div className="grid place-items-center h-10 w-10 rounded-full bg-emerald-600 text-white dark:bg-emerald-500 shrink-0 shadow-md">
                                            <Trophy className="h-5 w-5" />
                                        </div>
                                        <div>
                                            <div className="flex items-center gap-2">
                                                <span className="text-xs font-bold uppercase tracking-wider text-emerald-800 dark:text-emerald-300">
                                                    Lowest Quoted Winner
                                                </span>
                                                <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-200/80 text-emerald-900 font-semibold dark:bg-emerald-900 dark:text-emerald-200">
                                                    Best Value
                                                </span>
                                            </div>
                                            <h3 className="text-base font-bold text-slate-900 dark:text-slate-100 mt-0.5">
                                                {winner.proforma.supplier.legalName}
                                            </h3>
                                            {winner.savings > 0 && winner.otherCount > 0 && (
                                                <p className="text-xs text-emerald-700 dark:text-emerald-300 mt-0.5">
                                                    💡 Total Quoted Cost: <b>{fmtMoney(winner.proforma.totalAmount)} {winner.proforma.currency || "ETB"}</b> (Saves approx. {fmtMoney(winner.savings)} {winner.proforma.currency || "ETB"} / {winner.savingsPercent}% vs average).
                                                </p>
                                            )}
                                        </div>
                                    </div>
                                    <Button
                                        size="sm"
                                        className="bg-emerald-600 hover:bg-emerald-700 text-white shrink-0 self-start sm:self-center"
                                        onClick={() => onView(winner.proforma)}
                                    >
                                        <Eye className="h-3.5 w-3.5 mr-1" />
                                        Review Winner Proforma
                                    </Button>
                                </div>
                            </div>
                        )}

                        {/* View Mode Controls */}
                        {itemNames.length > 0 && (
                            <div className="flex items-center justify-between gap-3 flex-wrap kaldi-no-print border-b pb-3">
                                <div className="flex items-center gap-2">
                                    <span className="text-xs font-medium text-muted-foreground">Matrix Display Mode:</span>
                                    <div className="flex gap-1 bg-muted p-1 rounded-lg">
                                        <button
                                            type="button"
                                            onClick={() => setViewMode("unit")}
                                            className={cn(
                                                "px-3 py-1 text-xs font-medium rounded-md transition-colors",
                                                viewMode === "unit" ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"
                                            )}
                                        >
                                            Unit Prices
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => setViewMode("total")}
                                            className={cn(
                                                "px-3 py-1 text-xs font-medium rounded-md transition-colors",
                                                viewMode === "total" ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"
                                            )}
                                        >
                                            Line Totals (Qty x Unit)
                                        </button>
                                    </div>
                                </div>
                                <span className="text-xs text-muted-foreground">
                                    💡 Green highlights represent the best price per item.
                                </span>
                            </div>
                        )}

                        {/* Matrix Table */}
                        {itemNames.length > 0 ? (
                            <div className="border rounded-xl overflow-x-auto bg-card shadow-sm">
                                <table className="w-full text-xs sm:text-sm min-w-[650px] border-collapse">
                                    <thead>
                                        <tr className="bg-muted/60 border-b border-border">
                                            <th className="text-left px-3 py-3 font-semibold text-foreground w-1/3">
                                                Requested Line Item
                                            </th>
                                            {proformas.map((p) => {
                                                const isWinner = winner?.proforma?.id === p.id;
                                                return (
                                                    <th
                                                        key={p.id}
                                                        className={cn(
                                                            "text-right px-3 py-3 font-semibold whitespace-nowrap border-l border-border/50 align-top",
                                                            isWinner && "bg-emerald-50/50 dark:bg-emerald-950/30"
                                                        )}
                                                    >
                                                        <div className="flex flex-col items-end gap-0.5">
                                                            <span className="font-bold text-foreground truncate max-w-[170px]" title={p.supplier.legalName}>
                                                                {p.supplier.legalName}
                                                            </span>
                                                            <div className="flex items-center gap-1 mt-0.5">
                                                                <span className="text-[11px] font-normal text-muted-foreground">
                                                                    {p.request.referenceNo}
                                                                </span>
                                                                <ProformaStatusBadge status={p.status} />
                                                            </div>
                                                            {p.supplier?.paymentTerms && (
                                                                <span className="text-[10px] text-muted-foreground">
                                                                    Terms: {p.supplier.paymentTerms}
                                                                </span>
                                                            )}
                                                            <div className="flex items-center gap-1.5 mt-1 kaldi-no-print">
                                                                {p.filePath && (
                                                                    <a
                                                                        href={`/${p.filePath}`}
                                                                        target="_blank"
                                                                        rel="noopener noreferrer"
                                                                        className="inline-flex items-center gap-1 text-[11px] text-brand-600 hover:underline font-normal"
                                                                        title={p.fileName || "View Quotation File"}
                                                                    >
                                                                        <Paperclip className="h-3 w-3" />
                                                                        <span>File</span>
                                                                    </a>
                                                                )}
                                                                <Button
                                                                    size="sm"
                                                                    variant="ghost"
                                                                    className="h-6 text-[11px] px-1.5 text-primary hover:bg-primary/10"
                                                                    onClick={() => onView(p)}
                                                                >
                                                                    <Eye className="h-3 w-3 mr-0.5" />
                                                                    View
                                                                </Button>
                                                            </div>
                                                        </div>
                                                    </th>
                                                );
                                            })}
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-border">
                                        {itemNames.map((name) => {
                                            const details = itemDetails[name] || {};
                                            const avg = averagePricePerItem[name] || 0;

                                            return (
                                                <tr key={name} className="hover:bg-muted/30 transition-colors">
                                                    <td className="px-3 py-2.5">
                                                        <div className="font-medium text-foreground">{name}</div>
                                                        <div className="text-[11px] text-muted-foreground">
                                                            Qty: {details.quantity} {details.unit}
                                                        </div>
                                                    </td>
                                                    {proformas.map((p) => {
                                                        const item = (p.items || []).find((i) => i.itemName === name);
                                                        const unitPrice = item ? Number(item.unitPrice) : null;
                                                        const lineTotal = unitPrice != null ? unitPrice * (details.quantity || 1) : null;
                                                        const isBest = unitPrice != null && unitPrice === bestPricePerItem[name];
                                                        const displayVal = viewMode === "unit" ? unitPrice : lineTotal;

                                                        return (
                                                            <td
                                                                key={p.id}
                                                                className={cn(
                                                                    "px-3 py-2.5 text-right tabular-nums border-l border-border/40",
                                                                    isBest &&
                                                                        "bg-emerald-50/90 text-emerald-950 font-semibold dark:bg-emerald-950/70 dark:text-emerald-200"
                                                                )}
                                                            >
                                                                {displayVal != null ? (
                                                                    <div className="flex items-center justify-end gap-1.5 font-mono">
                                                                        {isBest && (
                                                                            <Trophy className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                                                                        )}
                                                                        <span>{fmtMoney(displayVal)}</span>
                                                                    </div>
                                                                ) : p.filePath ? (
                                                                    <div className="flex flex-col items-end text-muted-foreground">
                                                                        <span className="text-[10px] italic">Document Quote</span>
                                                                        <a
                                                                            href={`/${p.filePath}`}
                                                                            target="_blank"
                                                                            rel="noopener noreferrer"
                                                                            className="text-[10px] text-brand-600 hover:underline inline-flex items-center gap-0.5"
                                                                        >
                                                                            <Download className="h-3 w-3" /> View File
                                                                        </a>
                                                                    </div>
                                                                ) : (
                                                                    <span className="text-muted-foreground/40">—</span>
                                                                )}
                                                            </td>
                                                        );
                                                    })}
                                                </tr>
                                            );
                                        })}
                                    </tbody>
                                    <tfoot>
                                        <tr className="border-t-2 border-border bg-muted/50 font-bold">
                                            <td className="px-3 py-3 text-foreground">
                                                Total Quoted Cost
                                            </td>
                                            {proformas.map((p) => {
                                                const isWinner = winner?.proforma?.id === p.id;
                                                const pricedCount = (p.items || []).filter((i) => i.unitPrice != null).length;

                                                return (
                                                    <td
                                                        key={p.id}
                                                        className={cn(
                                                            "px-3 py-3 text-right tabular-nums border-l border-border/50",
                                                            isWinner && "bg-emerald-100/70 text-emerald-950 dark:bg-emerald-950 dark:text-emerald-200"
                                                        )}
                                                    >
                                                        <div className="flex flex-col items-end gap-1">
                                                            <div className="flex items-center gap-1 font-mono text-sm font-bold text-brand-700 dark:text-gold-300">
                                                                {isWinner && <Trophy className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />}
                                                                {p.totalAmount != null ? (
                                                                    `${fmtMoney(p.totalAmount)} ${p.currency || "ETB"}`
                                                                ) : editingTotalId === p.id ? (
                                                                    <div className="flex items-center gap-1 kaldi-no-print">
                                                                        <Input
                                                                            type="number"
                                                                            placeholder="Total ETB"
                                                                            className="h-7 w-24 text-xs font-normal"
                                                                            value={tempTotalVal}
                                                                            onChange={(e) => setTempTotalVal(e.target.value)}
                                                                        />
                                                                        <Button size="sm" className="h-7 px-2 text-xs" disabled={savingTotal} onClick={() => saveTotal(p.id)}>
                                                                            {savingTotal ? <Spinner className="h-3 w-3" /> : "Save"}
                                                                        </Button>
                                                                    </div>
                                                                ) : (
                                                                    <Button
                                                                        size="sm"
                                                                        variant="outline"
                                                                        className="h-7 text-xs text-brand-600 hover:text-brand-700 dark:text-gold-400 border-dashed kaldi-no-print"
                                                                        onClick={() => {
                                                                            setEditingTotalId(p.id);
                                                                            setTempTotalVal(p.totalAmount || "");
                                                                        }}
                                                                    >
                                                                        <Plus className="h-3 w-3 mr-1" /> Track Total
                                                                    </Button>
                                                                )}
                                                            </div>
                                                            <span className="text-[10px] font-normal text-muted-foreground">
                                                                {p.items?.length ? `${pricedCount}/${itemNames.length} items priced` : p.filePath ? "📄 Document Quote" : "No items priced"}
                                                            </span>
                                                        </div>
                                                    </td>
                                                );
                                            })}
                                        </tr>
                                    </tfoot>
                                </table>
                            </div>
                        ) : (
                            <div className="text-sm text-muted-foreground border rounded-xl p-5 bg-muted/20 text-center">
                                💡 Select proformas with line items or attached PDF/photo quotations to compare them side-by-side.
                            </div>
                        )}

                        {/* Official Print Signatures Box */}
                        <div className="kaldi-print-only pt-8 mt-6 border-t-2 border-slate-300">
                            <div className="text-xs font-bold text-slate-800 mb-3 uppercase tracking-wider">Procurement Committee Recommendation & Approval</div>
                            <div className="grid grid-cols-3 gap-6 text-xs">
                                <div>
                                    <div className="font-semibold text-slate-700">Committee Member 1:</div>
                                    <div className="mt-8 border-b border-slate-400"></div>
                                    <div className="text-[10px] text-slate-500 mt-1">Name, Signature & Date</div>
                                </div>
                                <div>
                                    <div className="font-semibold text-slate-700">Committee Member 2:</div>
                                    <div className="mt-8 border-b border-slate-400"></div>
                                    <div className="text-[10px] text-slate-500 mt-1">Name, Signature & Date</div>
                                </div>
                                <div>
                                    <div className="font-semibold text-slate-700">Procurement Manager Approval:</div>
                                    <div className="mt-8 border-b border-slate-400"></div>
                                    <div className="text-[10px] text-slate-500 mt-1">Signature, Stamp & Date</div>
                                </div>
                            </div>
                        </div>
                    </div>
                )}

                <DialogFooter className="kaldi-no-print">
                    <Button variant="outline" onClick={onClear}>
                        Clear selection
                    </Button>
                    {proformas.length > 0 && (
                        <>
                            <Button variant="outline" onClick={exportCsv}>
                                <FileSpreadsheet className="h-4 w-4 mr-1" />
                                Export CSV
                            </Button>
                            <Button
                                variant="outline"
                                onClick={() => {
                                    document.body.classList.add("kaldi-printing");
                                    window.print();
                                    setTimeout(() => document.body.classList.remove("kaldi-printing"), 500);
                                }}
                            >
                                <Printer className="h-4 w-4 mr-1" />
                                Print / Save PDF
                            </Button>
                        </>
                    )}
                    <Button onClick={() => onOpenChange(false)}>Close</Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}

function ManualEntryDialog({ open, onOpenChange, suppliers, onDone }) {
    const { toast } = useToast();
    const [supplierId, setSupplierId] = useState("");
    const [availableRequests, setAvailableRequests] = useState([]);
    const [requestId, setRequestId] = useState("");
    const [requestItems, setRequestItems] = useState([]);
    const [message, setMessage] = useState("");
    const [totalAmount, setTotalAmount] = useState("");
    const [notes, setNotes] = useState("");
    const [file, setFile] = useState(null);
    const [items, setItems] = useState([]);
    const [saving, setSaving] = useState(false);

    useEffect(() => {
        if (!open) {
            setSupplierId(""); setRequestId(""); setMessage(""); setTotalAmount(""); setNotes(""); setFile(null); setItems([]);
            return;
        }
        api(`/api/proforma-requests?perPage=100`)
            .then((reqs) => {
                const list = Array.isArray(reqs) ? reqs : (reqs.data || []);
                const openReqs = list.filter((r) => !["closed", "cancelled"].includes(r.status));
                setAvailableRequests(openReqs);
            })
            .catch(() => {});
    }, [open]);

    const sortedRequests = useMemo(() => {
        if (!supplierId) return availableRequests;
        const sid = Number(supplierId);
        return [...availableRequests].sort((a, b) => {
            const aResp = (a.respondedSupplierIds || []).map(Number).includes(sid) ? 1 : 0;
            const bResp = (b.respondedSupplierIds || []).map(Number).includes(sid) ? 1 : 0;
            return aResp - bResp;
        });
    }, [availableRequests, supplierId]);

    useEffect(() => {
        if (!requestId) {
            setRequestItems([]);
            setItems([]);
            return;
        }
        api(`/api/proforma-requests/${requestId}`).then((r) => {
            const list = r.items || [];
            setRequestItems(list);
            setItems(list.map((ri) => ({
                itemName: ri.itemName || "",
                quantity: Number(ri.quantity) || 1,
                unit: ri.unit || "pcs",
                unitPrice: "",
            })));
        }).catch(() => {
            setRequestItems([]);
            setItems([]);
        });
    }, [requestId]);

    const submit = async () => {
        if (!supplierId || !requestId) {
            toast({ title: "Select a supplier and request", variant: "destructive" });
            return;
        }
        const pricedItems = items.filter((r) => r.itemName?.trim() && r.unitPrice !== "" && Number(r.unitPrice) > 0);
        if (!file && !message.trim() && !totalAmount && pricedItems.length === 0) {
            toast({
                title: "Attach a proforma file or enter quote details",
                description: "Upload a PDF/Word/photo, enter a total amount, or fill item prices.",
                variant: "destructive",
            });
            return;
        }
        setSaving(true);
        try {
            const form = new FormData();
            form.append("supplierId", supplierId);
            form.append("requestId", requestId);
            if (message.trim()) form.append("message", message.trim());
            if (notes.trim()) form.append("notes", notes.trim());
            if (totalAmount !== "" && !isNaN(Number(totalAmount))) form.append("totalAmount", String(Number(totalAmount)));
            if (file) form.append("file", file);
            pricedItems.forEach((r, i) => {
                form.append(`items[${i}][itemName]`, r.itemName);
                form.append(`items[${i}][quantity]`, String(Number(r.quantity) || 0));
                form.append(`items[${i}][unit]`, r.unit || "pcs");
                form.append(`items[${i}][unitPrice]`, String(Number(r.unitPrice) || 0));
            });

            const res = await fetch("/api/proformas/manual", {
                method: "POST",
                body: form,
                credentials: "same-origin",
                headers: { Accept: "application/json" },
            });
            if (!res.ok) {
                const j = await res.json().catch(() => ({}));
                throw new Error(j.error || j.message || `Request failed (${res.status})`);
            }

            toast({ title: "Proforma saved", description: file ? `Attached ${file.name}` : "Proforma quotation recorded." });
            onDone();
        } catch (e) {
            toast({ title: "Failed", description: e.message, variant: "destructive" });
        } finally {
            setSaving(false);
        }
    };

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="max-w-3xl max-h-[90vh] flex flex-col p-6 sm:p-8 overflow-hidden">
                <DialogHeader className="shrink-0">
                    <DialogTitle className="flex items-center gap-2 text-lg font-bold">
                        <Upload className="h-5 w-5 text-brand-600 dark:text-gold-400" />
                        Attach / Save Supplier Proforma
                    </DialogTitle>
                    <DialogDescription className="text-xs text-muted-foreground">
                        Quickly attach a supplier's PDF, Word, Excel, or image proforma, or enter line-item prices.
                    </DialogDescription>
                </DialogHeader>

                <div className="flex-1 overflow-y-auto space-y-4 pr-1 py-2">
                    <div className="grid sm:grid-cols-2 gap-4">
                        <div>
                            <Label className="text-xs font-medium mb-1.5 block">1. Supplier *</Label>
                            <Select value={supplierId} onValueChange={setSupplierId}>
                                <SelectTrigger>
                                    <SelectValue placeholder="Choose a supplier…" />
                                </SelectTrigger>
                                <SelectContent>
                                    {suppliers.map((s) => (
                                        <SelectItem key={s.id} value={String(s.id)}>
                                            {s.legalName}
                                        </SelectItem>
                                    ))}
                                </SelectContent>
                            </Select>
                        </div>
                        <div>
                            <Label className="text-xs font-medium mb-1.5 block">2. Proforma Request (RFQ) *</Label>
                            <Select value={String(requestId || "")} onValueChange={setRequestId} disabled={sortedRequests.length === 0}>
                                <SelectTrigger>
                                    <SelectValue placeholder={sortedRequests.length ? "Choose an open RFQ…" : "No open RFQs"} />
                                </SelectTrigger>
                                <SelectContent>
                                    {sortedRequests.map((r) => {
                                        const alreadyQuoted = supplierId && (r.respondedSupplierIds || []).map(Number).includes(Number(supplierId));
                                        return (
                                            <SelectItem key={r.id} value={String(r.id)}>
                                                {r.referenceNo} — {r.title}{alreadyQuoted ? " (Quoted)" : ""}
                                            </SelectItem>
                                        );
                                    })}
                                </SelectContent>
                            </Select>
                        </div>
                    </div>

                    <div>
                        <Label className="text-xs font-medium mb-1.5 block">3. Attach Proforma Document (PDF, Word, Excel, Image)</Label>
                        <div className="flex items-center gap-2">
                            <label className={cn(
                                "flex-1 flex items-center justify-center gap-2.5 border-2 border-dashed rounded-xl px-4 py-4 text-sm cursor-pointer transition-colors",
                                file
                                    ? "border-primary bg-primary/5 text-foreground font-medium"
                                    : "border-border hover:border-primary/50 hover:bg-accent/40 text-muted-foreground"
                            )}>
                                <Upload className="h-4 w-4 text-primary shrink-0" />
                                <span className="truncate">
                                    {file ? file.name : "Click to attach PDF, Word (.doc/.docx), Excel, or Photo…"}
                                </span>
                                <input
                                    type="file"
                                    className="hidden"
                                    onChange={(e) => setFile(e.target.files?.[0] || null)}
                                    accept=".pdf,.jpg,.jpeg,.png,.webp,.gif,.doc,.docx,.xls,.xlsx,.csv,.txt,.ppt,.pptx"
                                />
                            </label>
                            {file && (
                                <Button type="button" variant="ghost" size="icon" onClick={() => setFile(null)} title="Remove file">
                                    <X className="h-4 w-4" />
                                </Button>
                            )}
                        </div>
                    </div>

                    <div className="grid sm:grid-cols-2 gap-4">
                        <div>
                            <Label className="text-xs font-medium mb-1.5 block">Quick Total Amount (ETB, optional)</Label>
                            <Input
                                type="number"
                                min="0"
                                step="0.01"
                                value={totalAmount}
                                onChange={(e) => setTotalAmount(e.target.value)}
                                placeholder="e.g. 25000 (auto-calculated if line prices filled)"
                            />
                        </div>
                        <div>
                            <Label className="text-xs font-medium mb-1.5 block">Summary / Notes (optional)</Label>
                            <Input
                                value={message}
                                onChange={(e) => setMessage(e.target.value)}
                                placeholder="Delivery date, payment terms, or supplier note…"
                            />
                        </div>
                    </div>

                    {requestId && (
                        <div>
                            <Label className="text-xs font-medium mb-1.5 block">Line Item Prices (optional — leave blank if attaching document only)</Label>
                            <ItemRows rows={items} setRows={setItems} requestItems={requestItems} disabled={false} />
                        </div>
                    )}

                    <div>
                        <Label className="text-xs font-medium mb-1.5 block">Internal Notes (optional)</Label>
                        <Input value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Received via email, physical paper, or WhatsApp…" />
                    </div>
                </div>

                <DialogFooter className="pt-3 border-t shrink-0">
                    <Button variant="outline" onClick={() => onOpenChange(false)}>
                        Cancel
                    </Button>
                    <Button onClick={submit} disabled={saving || !supplierId || !requestId}>
                        {saving && <Spinner className="h-4 w-4 mr-1" />}
                        Save Proforma
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}

export default ProformasView;
