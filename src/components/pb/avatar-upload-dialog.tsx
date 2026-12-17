import { Camera, Loader2, RefreshCw, Trash2, Upload, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { formatBytes, validateImageFile } from "@/components/panel/image-uploader";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Progress } from "@/components/ui/progress";
import { api, errMessage } from "@/lib/api";
import { DEFAULT_AVATAR_URL, avatarImgClass } from "@/lib/avatar";

/** Modal dialog for picking, previewing, uploading (ImgBB via backend), or removing a user profile photo. */
export function AvatarUploadDialog({
  open,
  onOpenChange,
  currentSrc,
  hasCustomAvatar,
  displayName,
  real,
  onAvatarSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  currentSrc: string;
  hasCustomAvatar: boolean;
  displayName: string;
  real: boolean;
  onAvatarSaved: (url: string) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [localPreview, setLocalPreview] = useState<string | null>(null);
  const [progress, setProgress] = useState(0);
  const [uploading, setUploading] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!selectedFile) { setLocalPreview(null); return undefined; }
    if (typeof URL !== "undefined" && URL.createObjectURL) {
      const objUrl = URL.createObjectURL(selectedFile);
      setLocalPreview(objUrl);
      return () => { URL.revokeObjectURL(objUrl); };
    }
    let cancelled = false;
    const reader = new FileReader();
    reader.onload = () => {
      if (!cancelled && typeof reader.result === "string") setLocalPreview(reader.result);
    };
    reader.readAsDataURL(selectedFile);
    return () => { cancelled = true; };
  }, [selectedFile]);

  const busy = uploading || removing;

  const resetState = () => {
    setSelectedFile(null);
    setProgress(0);
    setError(null);
  };

  const handleOpenChange = (next: boolean) => {
    if (busy) return;
    if (!next) resetState();
    onOpenChange(next);
  };

  const handleFile = (file: File | undefined | null) => {
    if (!file) return;
    const validationErr = validateImageFile(file);
    if (validationErr) {
      setError(validationErr);
      toast.error(validationErr);
      return;
    }
    setError(null);
    setProgress(0);
    setSelectedFile(file);
  };

  const doUpload = async () => {
    if (!selectedFile || busy) return;
    if (!real) {
      setUploading(true);
      setError(null);
      const reader = new FileReader();
      reader.onload = () => {
        setUploading(false);
        const res = typeof reader.result === "string" ? reader.result : "";
        if (!res) {
          setError("Could not read selected image file.");
          return;
        }
        onAvatarSaved(res);
        toast.success("Profile photo updated (demo)");
        resetState();
        onOpenChange(false);
      };
      reader.onerror = () => {
        setUploading(false);
        setError("Could not read selected image file.");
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
      const res = await api.upload<{ avatarUrl: string }>("/me/avatar", fd, pct => setProgress(pct));
      onAvatarSaved(res.avatarUrl);
      toast.success("Profile photo updated");
      resetState();
      onOpenChange(false);
    } catch (er) {
      const msg = errMessage(er, "Upload failed. Please try again.");
      setError(msg);
      toast.error(msg);
    } finally {
      setUploading(false);
    }
  };

  const doRemove = async () => {
    if (!hasCustomAvatar || busy) return;
    if (!real) {
      onAvatarSaved("");
      toast.success("Profile photo removed (demo)");
      resetState();
      onOpenChange(false);
      return;
    }

    setRemoving(true);
    setError(null);
    try {
      await api.del<{ avatarUrl: string }>("/me/avatar");
      onAvatarSaved("");
      toast.success("Profile photo removed");
      resetState();
      onOpenChange(false);
    } catch (er) {
      const msg = errMessage(er, "Could not remove photo. Please try again.");
      setError(msg);
      toast.error(msg);
    } finally {
      setRemoving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-[360px] rounded-2xl">
        <DialogHeader>
          <DialogTitle>Profile Photo</DialogTitle>
          <DialogDescription>Upload a JPG, PNG, WebP, GIF, or BMP image (max 32 MB).</DialogDescription>
        </DialogHeader>

        <input
          ref={inputRef}
          type="file"
          accept="image/png,image/jpeg,image/webp,image/gif,image/bmp"
          className="hidden"
          aria-label="Choose profile photo file"
          onChange={e => { handleFile(e.target.files?.[0]); e.target.value = ""; }}
        />

        <div className="flex flex-col items-center gap-4 pt-1">
          <div className="pb-me-avatar-ring rounded-full p-[3.5px]">
            <div className="h-24 w-24 overflow-hidden rounded-full border-[2.5px] border-white bg-[#FDECEF]">
              <img
                src={localPreview || currentSrc}
                alt={`${displayName} preview`}
                className={avatarImgClass(!localPreview && currentSrc === DEFAULT_AVATAR_URL)}
              />
            </div>
          </div>

          {selectedFile && (
            <div className="flex w-full items-center gap-2 rounded-xl border bg-muted/30 px-3 py-2 text-xs">
              <div className="min-w-0 flex-1">
                <p className="truncate font-semibold">{selectedFile.name}</p>
                <p className="text-muted-foreground">{formatBytes(selectedFile.size)} · Ready to upload</p>
              </div>
              <Button
                type="button"
                size="icon"
                variant="ghost"
                aria-label="Clear selected photo"
                disabled={busy}
                onClick={resetState}
                className="h-7 w-7 shrink-0"
              >
                <X className="h-4 w-4" />
              </Button>
            </div>
          )}

          {uploading && (
            <div className="w-full space-y-1">
              <Progress value={progress} className="h-2" />
              <p className="text-right text-[11px] font-medium text-[#C8001A]">Uploading… {progress}%</p>
            </div>
          )}

          {error && (
            <div className="flex w-full items-center justify-between gap-2 rounded-lg bg-destructive/10 px-3 py-2 text-xs text-destructive">
              <span>{error}</span>
              {selectedFile && (
                <Button type="button" size="sm" variant="outline" className="h-7 shrink-0 border-destructive/40 text-destructive" onClick={() => void doUpload()}>
                  <RefreshCw className="mr-1 h-3 w-3" />Retry
                </Button>
              )}
            </div>
          )}

          <div className="flex w-full flex-col gap-2">
            {selectedFile ? (
              <>
                <Button
                  type="button"
                  disabled={busy}
                  onClick={() => void doUpload()}
                  className="w-full rounded-full bg-gradient-to-r from-[#FF101B] to-[#A90016] text-white hover:opacity-95"
                >
                  {uploading ? <><Loader2 className="mr-1.5 h-4 w-4 animate-spin" />Uploading…</> : <><Upload className="mr-1.5 h-4 w-4" />Save Photo</>}
                </Button>
                <Button type="button" variant="outline" disabled={busy} onClick={() => inputRef.current?.click()} className="w-full rounded-full">
                  <Camera className="mr-1.5 h-4 w-4" />Choose Another
                </Button>
              </>
            ) : (
              <>
                <Button
                  type="button"
                  disabled={busy}
                  onClick={() => inputRef.current?.click()}
                  className="w-full rounded-full bg-gradient-to-r from-[#FF101B] to-[#A90016] text-white hover:opacity-95"
                >
                  <Camera className="mr-1.5 h-4 w-4" />Choose Photo
                </Button>
                {hasCustomAvatar && (
                  <Button
                    type="button"
                    variant="outline"
                    disabled={busy}
                    onClick={() => void doRemove()}
                    className="w-full rounded-full border-destructive/40 text-destructive hover:bg-destructive/5"
                  >
                    {removing ? <><Loader2 className="mr-1.5 h-4 w-4 animate-spin" />Removing…</> : <><Trash2 className="mr-1.5 h-4 w-4" />Remove Photo</>}
                  </Button>
                )}
              </>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

