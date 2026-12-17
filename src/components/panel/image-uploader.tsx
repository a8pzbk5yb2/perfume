import { Check, Copy, ExternalLink, ImagePlus, Loader2, RefreshCw, Trash2, Upload, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import { api, apiConfigured, errMessage, type ApiUploadedImage } from "@/lib/api";

export const MAX_IMAGE_BYTES = 32 * 1024 * 1024;
const ALLOWED_TYPES = new Set(["image/jpeg", "image/png", "image/gif", "image/webp", "image/bmp"]);

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function validateImageFile(file: File): string | null {
  if (!ALLOWED_TYPES.has(file.type) && !/\.(jpe?g|png|gif|webp|bmp)$/i.test(file.name)) {
    return "Select a valid image file (JPG, PNG, WebP, GIF, or BMP).";
  }
  if (file.size <= 0) return "Selected file is empty.";
  if (file.size > MAX_IMAGE_BYTES) return "Image exceeds the 32 MB limit.";
  return null;
}

export function ImgbbImageUploader({ value, onChange }: { value: string; onChange: (url: string) => void }) {
  const real = apiConfigured();
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragOver, setDragOver] = useState(false);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [localPreview, setLocalPreview] = useState<string | null>(null);
  const [progress, setProgress] = useState(0);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [uploaded, setUploaded] = useState<ApiUploadedImage | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!selectedFile) { setLocalPreview(null); return; }
    if (typeof URL === "undefined" || !URL.createObjectURL) return;
    const objUrl = URL.createObjectURL(selectedFile);
    setLocalPreview(objUrl);
    return () => { URL.revokeObjectURL(objUrl); };
  }, [selectedFile]);

  const handleFile = (file: File | undefined | null) => {
    if (!file) return;
    const err = validateImageFile(file);
    if (err) {
      setError(err);
      toast.error(err);
      return;
    }
    setError(null);
    setProgress(0);
    setSelectedFile(file);
  };

  const doUpload = async () => {
    if (!selectedFile || uploading) return;
    if (!real) {
      const reader = new FileReader();
      reader.onload = () => {
        const res = typeof reader.result === "string" ? reader.result : "";
        if (!res) return;
        onChange(res);
        setUploaded({ id: "demo", url: res, displayUrl: res, viewerUrl: "", deleteUrl: "", width: 0, height: 0, size: selectedFile.size });
        setSelectedFile(null);
        toast.success("Image attached (demo preview)");
      };
      reader.readAsDataURL(selectedFile);
      return;
    }

    setUploading(true);
    setError(null);
    setProgress(5);
    try {
      const fd = new FormData();
      fd.append("image", selectedFile);
      const res = await api.upload<{ image: ApiUploadedImage }>("/admin/plans/image", fd, pct => setProgress(pct));
      setUploaded(res.image);
      onChange(res.image.url);
      setSelectedFile(null);
      toast.success("Product image uploaded to ImgBB");
    } catch (er) {
      const msg = errMessage(er, "Upload failed. Please try again.");
      setError(msg);
      toast.error(msg);
    } finally {
      setUploading(false);
    }
  };

  const copyUrl = async (urlToCopy: string) => {
    try {
      await navigator.clipboard?.writeText(urlToCopy);
      setCopied(true);
      toast.success("Direct image URL copied");
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error("Could not copy URL");
    }
  };

  const activeUrl = uploaded?.url || value.trim();

  return <div className="min-w-0 space-y-2.5 rounded-xl border bg-muted/20 p-3">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <Label className="text-sm font-semibold">Product Image (ImgBB, max 32 MB)</Label>
      {activeUrl && <Button type="button" size="sm" variant="ghost" className="h-7 px-2 text-xs text-destructive" onClick={() => { onChange(""); setUploaded(null); setSelectedFile(null); setError(null); }}><Trash2 className="mr-1 h-3.5 w-3.5" />Remove</Button>}
    </div>

    <input ref={inputRef} type="file" accept="image/png,image/jpeg,image/webp,image/gif,image/bmp" className="hidden" aria-label="Choose product image file"
      onChange={e => { handleFile(e.target.files?.[0]); e.target.value = ""; }} />

    <div
      onDragOver={e => { e.preventDefault(); setDragOver(true); }}
      onDragLeave={() => setDragOver(false)}
      onDrop={e => { e.preventDefault(); setDragOver(false); handleFile(e.dataTransfer.files?.[0]); }}
      className={`flex flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed p-4 text-center transition-colors ${dragOver ? "border-primary bg-primary/5" : "border-border bg-card"}`}
    >
      <ImagePlus className="h-7 w-7 text-primary" />
      <p className="text-xs text-muted-foreground">Drag & drop a product image here, or</p>
      <Button type="button" size="sm" variant="outline" disabled={uploading} onClick={() => inputRef.current?.click()}>Browse Files</Button>
    </div>

    {selectedFile && localPreview && (
      <div className="space-y-2 rounded-xl border bg-card p-3">
        <div className="flex items-center gap-3">
          <img src={localPreview} alt="Selected preview" className="h-16 w-16 shrink-0 rounded-lg border object-contain bg-muted/30" />
          <div className="min-w-0 flex-1 text-xs">
            <p className="truncate font-semibold">{selectedFile.name}</p>
            <p className="text-muted-foreground">{formatBytes(selectedFile.size)} · Ready to upload</p>
          </div>
          <Button type="button" size="icon" variant="ghost" aria-label="Cancel selection" disabled={uploading} onClick={() => { setSelectedFile(null); setError(null); }}><X className="h-4 w-4" /></Button>
        </div>
        {uploading && <div className="space-y-1"><Progress value={progress} className="h-2" /><p className="text-right text-[11px] font-medium text-primary">Uploading… {progress}%</p></div>}
        {error && <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-destructive/10 px-2.5 py-2 text-xs text-destructive">
          <span>{error}</span>
          <Button type="button" size="sm" variant="outline" className="h-7 border-destructive/40 text-destructive" onClick={() => void doUpload()}><RefreshCw className="mr-1 h-3 w-3" />Retry</Button>
        </div>}
        <Button type="button" size="sm" className="w-full" disabled={uploading} onClick={() => void doUpload()}>
          {uploading ? <><Loader2 className="mr-1.5 h-4 w-4 animate-spin" />Uploading…</> : <><Upload className="mr-1.5 h-4 w-4" />Upload Image</>}
        </Button>
      </div>
    )}

    {!selectedFile && error && <p className="rounded-lg bg-destructive/10 px-2.5 py-2 text-xs text-destructive">{error}</p>}

    {activeUrl && (
      <div className="space-y-2 rounded-xl border bg-card p-3">
        <div className="flex items-center gap-3">
          <img src={uploaded?.displayUrl || activeUrl} alt="Uploaded product" className="h-16 w-16 shrink-0 rounded-lg border object-contain bg-muted/30" />
          <div className="min-w-0 flex-1 space-y-1">
            <p className="text-xs font-semibold text-success">Current Product Image</p>
            {uploaded && uploaded.size > 0 && (
              <p className="text-[11px] text-muted-foreground">
                {uploaded.width > 0 && uploaded.height > 0 ? `${uploaded.width} × ${uploaded.height} px · ` : ""}
                {formatBytes(uploaded.size)}
              </p>
            )}
            <div className="flex flex-wrap gap-2 text-[11px]">
              {uploaded?.viewerUrl && <a href={uploaded.viewerUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-medium text-primary hover:underline">Viewer <ExternalLink className="h-3 w-3" /></a>}
              {uploaded?.deleteUrl && <a href={uploaded.deleteUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-medium text-muted-foreground hover:text-destructive hover:underline">Delete Link <ExternalLink className="h-3 w-3" /></a>}
            </div>
          </div>
        </div>
        {!activeUrl.startsWith("data:") && (
          <div className="flex min-w-0 items-center gap-1.5">
            <Input value={activeUrl} readOnly aria-label="Direct image URL" className="h-8 min-w-0 flex-1 bg-muted/40 font-mono text-[11px]" />
            <Button type="button" size="sm" variant="outline" className="h-8 shrink-0" onClick={() => void copyUrl(activeUrl)}>
              {copied ? <><Check className="mr-1 h-3.5 w-3.5 text-success" />Copied</> : <><Copy className="mr-1 h-3.5 w-3.5" />Copy URL</>}
            </Button>
          </div>
        )}
      </div>
    )}

    <div>
      <Label className="text-xs text-muted-foreground">Or paste direct image URL (optional)</Label>
      <Input value={value} maxLength={500} placeholder="https://i.ibb.co/..." className="mt-1 h-8 text-xs" onChange={e => { onChange(e.target.value); if (uploaded && e.target.value !== uploaded.url) setUploaded(null); }} />
    </div>
  </div>;
}

