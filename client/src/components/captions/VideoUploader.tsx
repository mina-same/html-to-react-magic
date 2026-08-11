import { useRef, useState, useCallback } from "react";
import { Upload, Film, X, AlertCircle, Captions } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import type { VideoProject } from "@/types/captions";
import { uploadVideo } from "@/lib/caption-api";

const ACCEPTED = ".mp4,.mov,.webm,.m4v,.avi,.mkv";
const MAX_MB = 500;

type Props = {
  onUploaded: (project: VideoProject) => void;
};

export function VideoUploader({ onUploaded }: Props) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragOver, setDragOver] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);

  function validateFile(file: File): string | null {
    if (file.size === 0) return "الملف فارغ";
    if (file.size > MAX_MB * 1024 * 1024) return `حجم الملف يتجاوز الحد الأقصى ${MAX_MB} ميجابايت`;
    const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
    if (!["mp4", "mov", "webm", "m4v", "avi", "mkv"].includes(ext)) {
      return `صيغة غير مدعومة: .${ext}. استخدم MP4 أو MOV أو WebM أو M4V.`;
    }
    return null;
  }

  const handleFiles = useCallback((files: FileList | null) => {
    const file = files?.[0];
    if (!file) return;
    const validationError = validateFile(file);
    if (validationError) {
      setError(validationError);
      return;
    }
    setError(null);
    setSelectedFile(file);
  }, []);

  async function handleUpload() {
    if (!selectedFile) return;
    setUploading(true);
    setProgress(0);
    setError(null);
    try {
      const project = await uploadVideo(selectedFile, (pct) => setProgress(pct * 100));
      onUploaded(project);
    } catch (e) {
      setError(e instanceof Error ? e.message : "فشل الرفع");
    } finally {
      setUploading(false);
    }
  }

  function formatSize(bytes: number): string {
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} كيلوبايت`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} ميجابايت`;
  }

  return (
    <Card className="overflow-hidden border-brand-border">
      <CardHeader className="flex-row items-center gap-2.5 space-y-0 border-b py-3.5">
        <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-secondary text-primary">
          <Captions className="h-4 w-4" />
        </div>
        <div>
          <CardTitle className="text-sm">فيديو جديد</CardTitle>
          <p className="mt-0.5 text-xs text-muted-foreground">
            ترجمة نصية بالذكاء الاصطناعي مع توقيت دقيق لكل كلمة
          </p>
        </div>
      </CardHeader>

      <CardContent className="p-5">
        {/* Drop zone */}
        <div
          className={`relative cursor-pointer rounded-xl border-2 border-dashed p-10 text-center transition-colors ${
            dragOver
              ? "border-primary bg-primary/5"
              : "border-brand-border bg-secondary/40 hover:border-primary/50 hover:bg-secondary/60"
          }`}
          onDragOver={(e) => {
            e.preventDefault();
            setDragOver(true);
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragOver(false);
            handleFiles(e.dataTransfer.files);
          }}
          onClick={() => !selectedFile && inputRef.current?.click()}
        >
          <input
            ref={inputRef}
            type="file"
            accept={ACCEPTED}
            className="sr-only"
            onChange={(e) => handleFiles(e.target.files)}
          />

          {selectedFile ? (
            <div className="space-y-3">
              <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-primary/10 text-primary">
                <Film className="h-6 w-6" />
              </div>
              <div>
                <p className="mx-auto max-w-xs truncate font-semibold">{selectedFile.name}</p>
                <p className="mt-1 text-sm text-muted-foreground">
                  {formatSize(selectedFile.size)}
                </p>
              </div>
              <button
                type="button"
                className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
                onClick={(e) => {
                  e.stopPropagation();
                  setSelectedFile(null);
                  setError(null);
                  if (inputRef.current) inputRef.current.value = "";
                }}
              >
                <X className="h-3 w-3" /> إزالة
              </button>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-primary/10 text-primary">
                <Upload className="h-6 w-6" />
              </div>
              <div>
                <p className="font-semibold">اسحب الفيديو وأفلته هنا</p>
                <p className="mt-1 text-sm text-muted-foreground">أو اضغط للاختيار من جهازك</p>
              </div>
              <p className="text-xs text-muted-foreground">
                MP4, MOV, WebM, M4V — بحد أقصى {MAX_MB} ميجابايت
              </p>
            </div>
          )}
        </div>

        {/* Error */}
        {error && (
          <div className="mt-3 flex items-center gap-2 rounded-lg bg-destructive/10 p-3 text-sm text-destructive">
            <AlertCircle className="h-4 w-4 shrink-0" />
            {error}
          </div>
        )}

        {/* Progress */}
        {uploading && (
          <div className="mt-4 space-y-2">
            <div className="flex justify-between text-sm text-muted-foreground">
              <span>جاري الرفع…</span>
              <span className="tabular-nums">{Math.round(progress)}%</span>
            </div>
            <Progress value={progress} />
          </div>
        )}

        {/* Upload button */}
        {selectedFile && !uploading && (
          <Button className="mt-4 w-full" onClick={handleUpload} disabled={!!error}>
            رفع ومتابعة
          </Button>
        )}
      </CardContent>
    </Card>
  );
}
