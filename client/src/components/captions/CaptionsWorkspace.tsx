import { useState, useEffect, useCallback } from "react";
import type { ReactNode } from "react";
import { AlertCircle, Captions, Download, Film, Pencil, Sparkles, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/dashboard/EmptyState";
import type { ProjectStatus, VideoProject } from "@/types/captions";
import { VideoUploader } from "@/components/captions/VideoUploader";
import { TranscribePanel } from "@/components/captions/TranscribePanel";
import { CaptionEditor } from "@/components/captions/CaptionEditor";
import {
  checkServerHealth,
  listProjects,
  deleteProject,
  getVideoDownloadUrl,
} from "@/lib/caption-api";

type Step = "upload" | "transcribe" | "edit";

interface Props {
  /** True when rendered inside the association dashboard (bounded height, card frame). */
  embedded?: boolean;
}

const STATUS_META: Record<ProjectStatus, { label: string; className: string }> = {
  uploaded: { label: "بانتظار الترجمة", className: "bg-gray-100 text-gray-600" },
  "extracting-audio": { label: "قيد المعالجة", className: "bg-amber-50 text-amber-700" },
  transcribing: { label: "قيد الترجمة", className: "bg-amber-50 text-amber-700" },
  analyzing: { label: "قيد التحليل", className: "bg-amber-50 text-amber-700" },
  "building-timeline": { label: "قيد التجهيز", className: "bg-amber-50 text-amber-700" },
  ready: { label: "جاهز للتحرير", className: "bg-blue-50 text-blue-600" },
  rendering: { label: "جارٍ التصدير", className: "bg-amber-50 text-amber-700" },
  completed: { label: "تم التصدير", className: "bg-emerald-50 text-emerald-700" },
  failed: { label: "فشل", className: "bg-red-50 text-red-600" },
};

function relativeDate(iso: string): string {
  const diffMs = Date.now() - new Date(iso).getTime();
  const mins = Math.round(diffMs / 60000);
  if (mins < 1) return "الآن";
  if (mins < 60) return `منذ ${mins} د`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `منذ ${hours} س`;
  const days = Math.round(hours / 24);
  if (days < 7) return `منذ ${days} يوم`;
  return new Date(iso).toLocaleDateString("ar-SA", { day: "numeric", month: "short" });
}

function durationLabel(ms: number): string {
  const totalSec = Math.round(ms / 1000);
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return m > 0 ? `${m}:${String(s).padStart(2, "0")}` : `${s} ث`;
}

export default function CaptionsWorkspace({ embedded = false }: Props) {
  const [step, setStep] = useState<Step>("upload");
  const [project, setProject] = useState<VideoProject | null>(null);
  const [serverOk, setServerOk] = useState<boolean | null>(null);
  const [projects, setProjects] = useState<VideoProject[]>([]);

  // Check caption server on mount
  useEffect(() => {
    checkServerHealth().then((h) => setServerOk(h.ok));
  }, []);

  const refreshProjects = useCallback(() => {
    listProjects()
      .then(setProjects)
      .catch(() => setProjects([]));
  }, []);

  // Load existing projects whenever we're back on the upload step
  useEffect(() => {
    if (serverOk && step === "upload") refreshProjects();
  }, [serverOk, step, refreshProjects]);

  function openProject(p: VideoProject) {
    setProject(p);
    // Projects with captions go straight to the editor; fresh uploads to transcription
    setStep(p.captions.length > 0 ? "edit" : "transcribe");
  }

  async function handleDelete(id: string) {
    await deleteProject(id).catch(() => {});
    refreshProjects();
  }

  function frame(children: ReactNode) {
    return (
      <div dir="rtl" className={embedded ? "" : "min-h-screen bg-app-bg"}>
        {children}
      </div>
    );
  }

  if (serverOk === false) {
    return frame(
      <div className="flex min-h-[55vh] items-center justify-center p-8">
        <div className="w-full max-w-sm rounded-xl border bg-card p-6 text-center shadow-sm">
          <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-red-50 text-destructive">
            <AlertCircle className="h-5 w-5" />
          </div>
          <h2 className="text-base font-bold">خادم الترجمة النصية غير مُشغَّل</h2>
          <p className="mt-1.5 text-sm text-muted-foreground">
            يجب تشغيل خادم الترجمة النصية على{" "}
            <code dir="ltr" className="rounded bg-muted px-1">
              localhost:3001
            </code>
            .
          </p>
          <div dir="ltr" className="mt-4 rounded-lg bg-muted p-3 text-left font-mono text-xs">
            <p className="mb-1 text-muted-foreground"># في مجلد المشروع:</p>
            <p>OPENAI_API_KEY=sk-... npm run caption-server</p>
          </div>
        </div>
      </div>,
    );
  }

  if (serverOk === null) {
    return frame(
      <div className="flex min-h-[55vh] items-center justify-center">
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-primary border-t-transparent" />
      </div>,
    );
  }

  if (step === "edit" && project) {
    return (
      <div
        dir="ltr"
        className={
          embedded
            ? "h-[calc(100dvh-98px)] overflow-hidden rounded-xl border bg-background"
            : "h-dvh bg-background"
        }
      >
        <CaptionEditor
          initialProject={project}
          onBack={() => {
            setStep("upload");
            setProject(null);
          }}
        />
      </div>
    );
  }

  return frame(
    <div className={embedded ? "" : "mx-auto max-w-3xl px-6 py-10"}>
      {!embedded && (
        <div className="mb-6 flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary/10 text-primary">
            <Captions className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-xl font-bold">ريل كابشن</h1>
            <p className="text-sm text-muted-foreground">
              حوّل أي فيديو إلى ريل بترجمة نصية احترافية بالذكاء الاصطناعي
            </p>
          </div>
        </div>
      )}

      {step === "upload" && (
        <div className="space-y-6">
          <VideoUploader
            onUploaded={(p) => {
              setProject(p);
              setStep("transcribe");
            }}
          />

          <div>
            <div className="mb-3 flex items-center justify-between">
              <h2 className="flex items-center gap-1.5 text-sm font-semibold">
                <Sparkles className="h-3.5 w-3.5 text-gold" />
                فيديوهاتك
              </h2>
              {projects.length > 0 && (
                <span className="text-xs text-muted-foreground">{projects.length} فيديو</span>
              )}
            </div>

            {projects.length === 0 ? (
              <div className="rounded-xl border border-dashed">
                <EmptyState
                  icon={Film}
                  title="لا توجد فيديوهات بعد"
                  description="ابدأ برفع أول فيديو لك أعلاه لتوليد ترجمة نصية تلقائية."
                />
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {projects.map((p) => {
                  const status =
                    p.hasRender && p.status !== "failed"
                      ? STATUS_META.completed
                      : STATUS_META[p.status];
                  return (
                    <div
                      key={p.id}
                      className="group flex flex-col overflow-hidden rounded-xl border bg-card shadow-sm transition-shadow hover:shadow-md"
                    >
                      <button
                        className="flex h-24 items-center justify-center bg-gradient-to-br from-primary/10 via-secondary to-gold/10 text-primary transition-colors group-hover:from-primary/15"
                        onClick={() => openProject(p)}
                      >
                        <Film className="h-7 w-7 opacity-70" />
                      </button>

                      <div className="flex flex-1 flex-col gap-2 p-3">
                        <div className="flex items-start justify-between gap-2">
                          <p className="text-sm font-semibold">{relativeDate(p.createdAt)}</p>
                          <Badge className={`shrink-0 border-transparent ${status.className}`}>
                            {status.label}
                          </Badge>
                        </div>

                        <div className="flex items-center gap-2.5 text-xs text-muted-foreground">
                          <span className="tabular-nums">{durationLabel(p.durationMs)}</span>
                          <span aria-hidden>·</span>
                          <span>{p.captions.length} كلمة</span>
                        </div>

                        <div className="mt-auto flex items-center gap-1.5 pt-1">
                          <Button
                            size="sm"
                            variant="outline"
                            className="h-7 flex-1 text-xs"
                            onClick={() => openProject(p)}
                          >
                            <Pencil className="me-1.5 h-3 w-3" />
                            فتح
                          </Button>
                          {p.hasRender && (
                            <Button asChild size="sm" className="h-7 text-xs">
                              <a href={getVideoDownloadUrl(p.id)} download>
                                <Download className="me-1.5 h-3 w-3" />
                                MP4
                              </a>
                            </Button>
                          )}
                          <Button
                            size="icon"
                            variant="ghost"
                            className="h-7 w-7 shrink-0 text-muted-foreground hover:text-destructive"
                            onClick={() => handleDelete(p.id)}
                            title="حذف المشروع"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {step === "transcribe" && project && (
        <TranscribePanel
          project={project}
          onReady={(p) => {
            setProject(p);
            setStep("edit");
          }}
        />
      )}
    </div>,
  );
}
