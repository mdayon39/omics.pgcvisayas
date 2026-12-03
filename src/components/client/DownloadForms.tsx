"use client";

import { useEffect, useRef, useState } from "react";
import {
  ref,
  getDownloadURL,
  getBlob,
  uploadBytes,
  deleteObject,
} from "firebase/storage";
import {
  collection,
  addDoc,
  serverTimestamp,
  onSnapshot,
  query,
  where,
  deleteDoc,
  doc,
  Timestamp,
} from "firebase/firestore";
import { storage, db } from "@/lib/firebase";
import {
  FileText,
  Loader2,
  Upload,
  CheckCircle2,
  Clock,
  X,
  Paperclip,
  Eye,
  Trash2,
  Calendar as CalendarIcon,
} from "lucide-react";
import { toast } from "sonner";
import { v4 as uuidv4 } from "uuid";
import useAuth from "@/hooks/useAuth";
import { format, isValid, parseISO, startOfDay } from "date-fns";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Calendar as CalendarPicker } from "@/components/ui/calendar";

interface FormEntry {
  label: string;
  description: string;
  portalDescription: string;
  revision: string;
  storagePath: string;
  formKey: string;
}

const PORTAL_FORMS: FormEntry[] = [
  {
    label: "Sample Submission Requirements",
    description: "VSF-LR-SSR Rev. 005 — Read before submitting samples",
    portalDescription: "Read before submitting samples",
    revision: "VSF-LR-SSR · Rev. 005",
    storagePath:
      "forms/VSF-LR-SSR_Sample Submission Requirements and Form_v6.pdf",
    formKey: "ssreq",
  },
  {
    label: "Sample Submission Form",
    description: "PGCV-LF-SSF Rev. 001 — Attach and Submit the Completed Form",
    portalDescription: "Attach and Submit the Completed Form",
    revision: "PGCV-LF-SSF · Rev. 001",
    storagePath: "forms/Sample_Submission_Form.pdf",
    formKey: "ssf",
  },
];

interface TemplateState {
  url: string | null;
  loading: boolean;
  error: boolean;
}

interface SubmittedFile {
  id: string;
  fileName: string;
  downloadURL: string;
  storagePath: string;
  size?: number;
  uploadedAt: Timestamp | null;
  plannedSampleSubmissionDate?: string;
  acknowledgedByAdmin?: boolean;
  acknowledgedAt?: Timestamp | null;
}

interface DownloadFormsProps {
  projectId: string;
  referenceClientDesign?: boolean;
}

export default function DownloadForms({
  projectId,
  referenceClientDesign = false,
}: DownloadFormsProps) {
  const { user } = useAuth();
  const [templateStates, setTemplateStates] = useState<TemplateState[]>(
    PORTAL_FORMS.map(() => ({ url: null, loading: true, error: false })),
  );
  const [downloadingIdx, setDownloadingIdx] = useState<number | null>(null);
  const [uploadingKey, setUploadingKey] = useState<string | null>(null);
  const [submittedFiles, setSubmittedFiles] = useState<
    Record<string, SubmittedFile[]>
  >({});
  const [attachedFiles, setAttachedFiles] = useState<
    Record<string, File | null>
  >({});
  const [plannedSampleSubmissionDate, setPlannedSampleSubmissionDate] =
    useState("");
  const [plannedDatePickerOpen, setPlannedDatePickerOpen] = useState(false);
  const fileInputRefs = useRef<Record<string, HTMLInputElement | null>>({});

  // Load template download URLs
  useEffect(() => {
    PORTAL_FORMS.forEach((form, i) => {
      getDownloadURL(ref(storage, form.storagePath))
        .then((url) =>
          setTemplateStates((prev) =>
            prev.map((s, idx) =>
              idx === i ? { url, loading: false, error: false } : s,
            ),
          ),
        )
        .catch(() =>
          setTemplateStates((prev) =>
            prev.map((s, idx) =>
              idx === i ? { url: null, loading: false, error: true } : s,
            ),
          ),
        );
    });
  }, []);

  // Realtime listener for uploaded submissions
  // No orderBy to avoid requiring a composite Firestore index — sorted client-side.
  useEffect(() => {
    if (!projectId) return;

    const q = query(
      collection(db, "clientFormSubmissions"),
      where("projectId", "==", projectId),
    );

    const unsub = onSnapshot(
      q,
      (snap) => {
        const grouped: Record<string, SubmittedFile[]> = {};
        snap.forEach((d) => {
          const data = d.data();
          const key = data.formKey as string;
          if (!grouped[key]) grouped[key] = [];
          grouped[key].push({
            id: d.id,
            fileName: data.fileName,
            downloadURL: data.downloadURL,
            storagePath: data.storagePath,
            size: typeof data.size === "number" ? data.size : undefined,
            uploadedAt: data.uploadedAt ?? null,
            plannedSampleSubmissionDate:
              typeof data.plannedSampleSubmissionDate === "string"
                ? data.plannedSampleSubmissionDate
                : undefined,
            acknowledgedByAdmin: data.acknowledgedByAdmin ?? false,
            acknowledgedAt: data.acknowledgedAt ?? null,
          });
        });
        // Sort each group newest-first
        for (const key of Object.keys(grouped)) {
          grouped[key].sort(
            (a, b) =>
              (b.uploadedAt?.toMillis() ?? 0) - (a.uploadedAt?.toMillis() ?? 0),
          );
        }
        setSubmittedFiles(grouped);
      },
      (error) => {
        console.error("DownloadForms: Firestore error", error);
      },
    );

    return () => unsub();
  }, [projectId]);

  const handleDownloadTemplate = async (form: FormEntry, index: number) => {
    try {
      setDownloadingIdx(index);
      const fileRef = ref(storage, form.storagePath);
      let blob: Blob;
      try {
        blob = await getBlob(fileRef);
      } catch {
        const url = await getDownloadURL(fileRef);
        const res = await fetch(url);
        if (!res.ok) throw new Error("Network error");
        blob = await res.blob();
      }
      const blobUrl = window.URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = blobUrl;
      link.download = form.storagePath.split("/").pop() || "form.pdf";
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      window.URL.revokeObjectURL(blobUrl);
    } catch {
      const url = templateStates[index].url;
      if (url) {
        window.open(url, "_blank");
        toast.info("Opening in new tab (direct download restricted)");
      } else {
        toast.error("Download failed. Please try viewing the file instead.");
      }
    } finally {
      setDownloadingIdx(null);
    }
  };

  const handleAttachFile = (form: FormEntry, file: File) => {
    if (!file) return;
    if (file.type !== "application/pdf") {
      toast.error("Only PDF files are accepted.");
      return;
    }
    if (file.size > 20 * 1024 * 1024) {
      toast.error("File must be under 20 MB.");
      return;
    }
    setAttachedFiles((prev) => ({ ...prev, [form.formKey]: file }));
    toast.success(`"${file.name}" attached. Review and confirm upload.`);
  };

  const handleRemoveAttachment = (formKey: string) => {
    setAttachedFiles((prev) => ({ ...prev, [formKey]: null }));
    if (formKey === "ssf") {
      setPlannedSampleSubmissionDate("");
      setPlannedDatePickerOpen(false);
    }
    const input = fileInputRefs.current[formKey];
    if (input) input.value = "";
  };

  const handleUpload = async (form: FormEntry) => {
    const file = attachedFiles[form.formKey];
    if (!file) {
      toast.error("No file attached.");
      return;
    }
    if (form.formKey === "ssf" && !plannedSampleSubmissionDate) {
      toast.error("Select the planned sample submission date.");
      return;
    }

    try {
      setUploadingKey(form.formKey);

      const ext = file.name.split(".").pop() || "pdf";
      const timestamp = Date.now();
      const uniqueName = `${form.formKey}-${timestamp}-${uuidv4()}.${ext}`;
      const storagePath = `client-form-submissions/${projectId}/${uniqueName}`;
      const fileRef = ref(storage, storagePath);
      await uploadBytes(fileRef, file);
      const downloadURL = await getDownloadURL(fileRef);

      const uploadedDoc = await addDoc(
        collection(db, "clientFormSubmissions"),
        {
          projectId,
          formKey: form.formKey,
          formLabel: form.label,
          fileName: file.name,
          storagePath,
          downloadURL,
          size: file.size,
          uploadedAt: serverTimestamp(),
          uploadedBy: user?.email ?? "client",
          ...(user?.uid ? { uuid: user.uid } : {}),
          ...(form.formKey === "ssf" && plannedSampleSubmissionDate
            ? { plannedSampleSubmissionDate }
            : {}),
          acknowledgedByAdmin: false,
        },
      );

      setSubmittedFiles((previous) => ({
        ...previous,
        [form.formKey]: [
          {
            id: uploadedDoc.id,
            fileName: file.name,
            downloadURL,
            storagePath,
            size: file.size,
            uploadedAt: Timestamp.now(),
            ...(form.formKey === "ssf" && plannedSampleSubmissionDate
              ? { plannedSampleSubmissionDate }
              : {}),
            acknowledgedByAdmin: false,
            acknowledgedAt: null,
          },
          ...(previous[form.formKey] ?? []).filter(
            (submitted) => submitted.downloadURL !== downloadURL,
          ),
        ],
      }));
      toast.success(`"${file.name}" uploaded successfully.`);
      setAttachedFiles((prev) => ({ ...prev, [form.formKey]: null }));
      if (form.formKey === "ssf") {
        setPlannedSampleSubmissionDate("");
        setPlannedDatePickerOpen(false);
      }
    } catch (err) {
      console.error("Upload failed:", err);
      toast.error("Upload failed. Please try again.");
    } finally {
      setUploadingKey(null);
      const input = fileInputRefs.current[form.formKey];
      if (input) input.value = "";
    }
  };

  const handleDelete = async (
    fileId: string,
    storagePath: string,
    fileName: string,
  ) => {
    try {
      await deleteDoc(doc(db, "clientFormSubmissions", fileId));
      try {
        await deleteObject(ref(storage, storagePath));
      } catch {
        // Storage file may already be gone — ignore
      }
      setSubmittedFiles((previous) => {
        const next = { ...previous };
        for (const key of Object.keys(next)) {
          next[key] = next[key].filter((submitted) => submitted.id !== fileId);
        }
        return next;
      });
      toast.success(`"${fileName}" removed.`);
    } catch {
      toast.error("Could not remove the file. Please try again.");
    }
  };

  return (
    <div
      className={cn(
        "ml-5 mb-2 space-y-2",
        referenceClientDesign &&
          "m-0 overflow-hidden rounded-xl border border-slate-200 bg-white",
      )}
    >
      {PORTAL_FORMS.map((form, i) => {
        const { url, loading, error } = templateStates[i];
        const isDownloading = downloadingIdx === i;
        const isUploading = uploadingKey === form.formKey;
        const uploaded = submittedFiles[form.formKey] ?? [];
        const attachedFile = attachedFiles[form.formKey];
        const parsedPlannedDate = plannedSampleSubmissionDate
          ? parseISO(plannedSampleSubmissionDate)
          : undefined;
        const selectedPlannedDate =
          parsedPlannedDate && isValid(parsedPlannedDate)
            ? parsedPlannedDate
            : undefined;
        // Hide upload button if any file is still pending admin acknowledgement
        const hasPendingUpload = uploaded.some((f) => !f.acknowledgedByAdmin);
        const formatPlannedSubmissionDate = (date: string) => {
          const parsed = parseISO(date);
          return isValid(parsed) ? format(parsed, "MMM d, yyyy") : date;
        };

        return (
          <div
            key={form.formKey}
            className={cn(
              "rounded-lg border border-slate-100 bg-slate-50 overflow-hidden",
              referenceClientDesign &&
                "border-0 border-b border-slate-200 bg-white last:border-b-0",
            )}
          >
            {/* Header row */}
            <div
              className={cn(
                "w-full flex items-center justify-between gap-2 px-3 py-1.5",
                referenceClientDesign &&
                  "flex-wrap items-start gap-3 px-4 py-3",
              )}
            >
              {referenceClientDesign ? (
                <>
                  <div className="min-w-0 flex-1">
                    <h3 className="text-sm font-semibold leading-5 text-slate-900">
                      {form.label}
                    </h3>
                    <div className="mt-1 flex flex-wrap items-center gap-2">
                      <p className="text-xs leading-5 text-slate-600">
                        {form.portalDescription}
                      </p>
                      <span className="font-mono text-[11px] font-medium text-[#b23a24]">
                        {form.revision}
                      </span>
                    </div>
                  </div>
                  {loading ? (
                    <Loader2 className="mt-1 h-4 w-4 shrink-0 animate-spin text-red-500" />
                  ) : error ? (
                    <span className="shrink-0 text-[10px] font-medium text-red-500">
                      Unavailable
                    </span>
                  ) : (
                    <a
                      href={url || "#"}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={(e) => {
                        if (!url) e.preventDefault();
                      }}
                      aria-label={`View ${form.label}`}
                      className={cn(
                        "inline-flex h-10 shrink-0 items-center gap-2 rounded-lg border border-[#ef9d91] px-4 text-xs font-semibold text-[#a62d1d] transition-colors hover:bg-red-50",
                        !url && "pointer-events-none opacity-50",
                      )}
                    >
                      {isDownloading ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <Eye className="h-4 w-4" />
                      )}
                      View
                    </a>
                  )}
                </>
              ) : (
                <>
                  <div className="min-w-0 flex-1">
                    {loading ? (
                      <span className="text-xs font-medium text-slate-400">
                        {form.label}
                      </span>
                    ) : error ? (
                      <span className="text-xs font-medium text-slate-400">
                        {form.label}
                      </span>
                    ) : (
                      <a
                        href={url || "#"}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={(e) => {
                          if (!url) e.preventDefault();
                        }}
                        className="inline-flex items-center gap-1.5 text-[11px] font-bold text-orange-600 border border-orange-200 bg-white rounded-md px-2 py-0.5 hover:bg-orange-50 transition-colors"
                      >
                        {isDownloading ? (
                          <Loader2 className="h-3 w-3 animate-spin" />
                        ) : null}
                        {form.label}
                      </a>
                    )}
                    <p className="text-[10px] text-slate-400 mt-0.5 leading-snug">
                      {form.description}
                    </p>
                  </div>
                  {loading && (
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-slate-300 shrink-0" />
                  )}
                  {error && (
                    <span className="text-[10px] text-red-400 shrink-0">
                      Unavailable
                    </span>
                  )}
                </>
              )}
            </div>

            {/* Upload panel */}
            <div
              className={cn(
                "border-t border-slate-100 px-3 py-2 bg-white/60 space-y-1.5",
                referenceClientDesign &&
                  (uploaded.length > 0 || form.formKey !== "ssreq"
                    ? "border-t-0 px-4 pb-3 pt-0"
                    : "hidden"),
              )}
            >
              {/* Uploaded files listed ABOVE the upload button */}
              {uploaded.length > 0 && (
                <div className="space-y-2">
                  {uploaded.map((f) => (
                    <div key={f.id} className="space-y-1.5">
                      <div
                        className={cn(
                          "flex items-center gap-1.5 rounded-md bg-slate-50 border border-slate-100 px-2 py-0.5",
                          referenceClientDesign &&
                            "gap-2.5 rounded-lg border border-slate-200 bg-white px-2.5 py-2",
                        )}
                      >
                        <span
                          className={cn(
                            "flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-orange-50",
                            referenceClientDesign
                              ? "h-9 w-9 rounded-lg bg-[#fff1ed]"
                              : "hidden",
                          )}
                        >
                          {referenceClientDesign ? (
                            <span className="relative flex h-7 w-6 items-center justify-center">
                              <FileText className="h-7 w-6 text-red-600" />
                              <span className="absolute bottom-0.5 rounded-sm bg-white px-0.5 text-[7px] font-bold leading-3 text-red-700">
                                PDF
                              </span>
                            </span>
                          ) : (
                            <FileText className="h-4 w-4 text-orange-700" />
                          )}
                        </span>
                        {!referenceClientDesign &&
                          (f.acknowledgedByAdmin ? (
                            <CheckCircle2 className="h-2.5 w-2.5 shrink-0 text-emerald-500" />
                          ) : (
                            <Clock className="h-2.5 w-2.5 shrink-0 text-amber-400" />
                          ))}
                        <div className="flex min-w-0 flex-1 flex-col items-start gap-0.5">
                          <a
                            href={f.downloadURL}
                            target="_blank"
                            rel="noopener noreferrer"
                            onClick={(e) => e.stopPropagation()}
                            className={cn(
                              "text-[11px] font-medium text-orange-600 hover:underline truncate",
                              referenceClientDesign &&
                                "max-w-full text-xs font-semibold text-slate-900 no-underline hover:text-slate-900",
                            )}
                            title={`View ${f.fileName}`}
                          >
                            {f.fileName}
                          </a>
                          <span
                            className={cn(
                              "text-[9px] text-slate-400 shrink-0",
                              referenceClientDesign &&
                                "text-[11px] text-slate-500",
                            )}
                          >
                            {referenceClientDesign ? (
                              <>
                                PDF ·{" "}
                                {typeof f.size === "number"
                                  ? f.size >= 1024 * 1024
                                    ? `${(f.size / (1024 * 1024)).toFixed(1)} MB`
                                    : `${(f.size / 1024).toFixed(1)} KB`
                                  : "—"}{" "}
                                {f.acknowledgedByAdmin && (
                                  <>
                                    {" · Acknowledged on "}
                                    {f.acknowledgedAt
                                      ? format(
                                          f.acknowledgedAt.toDate(),
                                          "MMM d, yyyy",
                                        )
                                      : "—"}
                                  </>
                                )}
                                {form.formKey === "ssf" &&
                                  f.plannedSampleSubmissionDate && (
                                    <>
                                      {" · Planned sample delivery: "}
                                      {formatPlannedSubmissionDate(
                                        f.plannedSampleSubmissionDate,
                                      )}
                                    </>
                                  )}
                              </>
                            ) : f.uploadedAt ? (
                              format(
                                f.uploadedAt.toDate(),
                                "MMM d, yyyy h:mm a",
                              )
                            ) : (
                              "—"
                            )}
                          </span>
                        </div>
                        {referenceClientDesign && (
                          <span
                            className={cn(
                              "ml-auto inline-flex shrink-0 items-center gap-0.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold",
                              f.acknowledgedByAdmin
                                ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                                : "border-blue-200 bg-blue-50 text-blue-700",
                            )}
                          >
                            <CheckCircle2
                              className={cn(
                                "h-2.5 w-2.5",
                                f.acknowledgedByAdmin
                                  ? "text-emerald-700"
                                  : "text-blue-700",
                              )}
                            />
                            {f.acknowledgedByAdmin
                              ? "Acknowledged"
                              : "Submitted"}
                          </span>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {/* Attach/Upload workflow — hidden while a pending (unacknowledged) file exists, and hidden for read-only forms */}
              {!hasPendingUpload && form.formKey !== "ssreq" && (
                <div className="space-y-1.5">
                  {!attachedFile ? (
                    <div className="flex items-center gap-2">
                      <input
                        type="file"
                        accept="application/pdf"
                        className="hidden"
                        ref={(el) => {
                          fileInputRefs.current[form.formKey] = el;
                        }}
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          if (file) handleAttachFile(form, file);
                        }}
                        onClick={(e) => e.stopPropagation()}
                      />
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          fileInputRefs.current[form.formKey]?.click();
                        }}
                        disabled={isUploading}
                        className={cn(
                          "flex items-center gap-1.5 text-xs font-bold text-orange-600 bg-white hover:bg-orange-600 hover:text-white border border-orange-500 rounded-full px-3 py-1 transition-all shrink-0 disabled:opacity-50",
                          referenceClientDesign &&
                            "h-10 rounded-lg border-[#9d3f24] bg-[#92351f] px-4 text-sm text-white hover:border-[#7f2d1a] hover:bg-[#7f2d1a]",
                        )}
                      >
                        <Paperclip className="h-3.5 w-3.5" />
                        {referenceClientDesign && uploaded.length > 0
                          ? "Attach another form"
                          : "Attach Form"}
                      </button>
                    </div>
                  ) : (
                    <div
                      className={cn(
                        "space-y-2",
                        referenceClientDesign &&
                          "space-y-0 overflow-hidden rounded-lg border border-slate-200 bg-white",
                      )}
                    >
                      <div
                        className={cn(
                          "flex items-center gap-2 p-2 bg-blue-50/50 border border-blue-200 rounded-lg",
                          referenceClientDesign &&
                            "flex-col items-stretch gap-2 rounded-none border-0 border-b border-slate-200 bg-white p-2.5 sm:flex-row sm:items-center sm:gap-2.5",
                        )}
                      >
                        {referenceClientDesign ? (
                          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#fff1ed]">
                            <span className="relative flex h-7 w-6 items-center justify-center">
                              <FileText className="h-7 w-6 text-red-600" />
                              <span className="absolute bottom-0.5 rounded-sm bg-white px-0.5 text-[7px] font-bold leading-3 text-red-700">
                                PDF
                              </span>
                            </span>
                          </span>
                        ) : (
                          <FileText className="h-4 w-4 shrink-0 text-blue-600" />
                        )}
                        <div className="flex-1 min-w-0">
                          <p className="truncate text-xs font-semibold text-slate-900">
                            {attachedFile.name}
                          </p>
                          {referenceClientDesign ? (
                            <p className="flex flex-wrap items-center gap-x-1.5 text-[11px] leading-5 text-slate-500">
                              <span>
                                PDF ·{" "}
                                {attachedFile.size >= 1024 * 1024
                                  ? `${(attachedFile.size / (1024 * 1024)).toFixed(1)} MB`
                                  : `${(attachedFile.size / 1024).toFixed(1)} KB`}
                              </span>
                              {(form.formKey !== "ssf" ||
                                plannedSampleSubmissionDate) && (
                                <span className="inline-flex items-center gap-1 text-emerald-700">
                                  <CheckCircle2 className="h-3 w-3" />
                                  Ready to upload
                                </span>
                              )}
                            </p>
                          ) : (
                            <p className="text-[11px] leading-5 text-slate-500">
                              {(attachedFile.size / 1024).toFixed(1)} KB
                            </p>
                          )}
                        </div>
                        <a
                          href={URL.createObjectURL(attachedFile)}
                          target="_blank"
                          rel="noopener noreferrer"
                          onClick={(e) => e.stopPropagation()}
                          className={cn(
                            "p-1 hover:bg-blue-100 rounded transition-colors",
                            referenceClientDesign &&
                              "self-end rounded-md p-1.5 hover:bg-slate-100 sm:self-auto",
                          )}
                          title="Preview file"
                          aria-label={`Preview ${attachedFile.name}`}
                        >
                          <Eye
                            className={cn(
                              "h-3.5 w-3.5 text-blue-600",
                              referenceClientDesign && "h-4 w-4 text-slate-700",
                            )}
                          />
                        </a>
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            handleRemoveAttachment(form.formKey);
                          }}
                          className={cn(
                            "p-1 hover:bg-red-100 rounded transition-colors",
                            referenceClientDesign &&
                              "self-end rounded-md p-1.5 hover:bg-slate-100 sm:self-auto",
                          )}
                          title="Remove attachment"
                          aria-label={`Remove ${attachedFile.name}`}
                        >
                          {referenceClientDesign ? (
                            <Trash2 className="h-4 w-4 text-red-600" />
                          ) : (
                            <X className="h-3.5 w-3.5 text-red-600" />
                          )}
                        </button>
                        {referenceClientDesign && (
                          <>
                            <span className="hidden h-7 w-px shrink-0 bg-slate-200 sm:block" />
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                void handleUpload(form);
                              }}
                              disabled={
                                isUploading ||
                                (form.formKey === "ssf" &&
                                  !plannedSampleSubmissionDate)
                              }
                              className="inline-flex h-9 w-full shrink-0 items-center justify-center gap-1.5 rounded-lg bg-[#92351f] px-4 text-sm font-semibold text-white transition-colors hover:bg-[#7f2d1a] disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto"
                            >
                              {isUploading ? (
                                <Loader2 className="h-4 w-4 animate-spin" />
                              ) : (
                                <Upload className="h-4 w-4" />
                              )}
                              {isUploading ? "Uploading…" : "Upload form"}
                            </button>
                          </>
                        )}
                      </div>
                      {form.formKey === "ssf" && (
                        <div
                          className={cn(
                            "space-y-2 rounded-lg border border-slate-200 bg-white p-3",
                            referenceClientDesign &&
                              "rounded-none border-0 bg-slate-50 p-4",
                          )}
                        >
                          <label
                            className={cn(
                              "block text-xs font-semibold text-slate-900",
                              referenceClientDesign && "text-[13px]",
                            )}
                          >
                            When do you plan to send your samples to PGC Visayas?
                            <span className="ml-1 text-red-600">*</span>
                          </label>
                          <Popover
                            open={plannedDatePickerOpen}
                            onOpenChange={setPlannedDatePickerOpen}
                          >
                            <PopoverTrigger asChild>
                              <Button
                                type="button"
                                variant="outline"
                                disabled={isUploading}
                                aria-label="Select planned sample submission date"
                                className={cn(
                                  "h-10 w-full justify-start border-slate-300 bg-white px-3 text-left font-normal text-slate-700 sm:w-[295px]",
                                  !selectedPlannedDate &&
                                    "text-muted-foreground",
                                )}
                              >
                                <CalendarIcon className="mr-2 h-4 w-4 text-[#b23a24]" />
                                {selectedPlannedDate
                                  ? format(selectedPlannedDate, "PPP")
                                  : "Select date"}
                              </Button>
                            </PopoverTrigger>
                            <PopoverContent
                              className="w-auto p-0"
                              align="start"
                            >
                              <CalendarPicker
                                mode="single"
                                selected={selectedPlannedDate}
                                onSelect={(date) => {
                                  setPlannedSampleSubmissionDate(
                                    date ? format(date, "yyyy-MM-dd") : "",
                                  );
                                  setPlannedDatePickerOpen(false);
                                }}
                                disabled={{ before: startOfDay(new Date()) }}
                                initialFocus
                              />
                            </PopoverContent>
                          </Popover>
                        </div>
                      )}
                      {!referenceClientDesign && (
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            void handleUpload(form);
                          }}
                          disabled={
                            isUploading ||
                            (form.formKey === "ssf" &&
                              !plannedSampleSubmissionDate)
                          }
                          className="flex w-full items-center justify-center gap-1.5 rounded-full bg-[#166FB5] px-3 py-1.5 text-[11px] font-medium text-white transition-colors hover:bg-[#0e4f8a] disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          {isUploading ? (
                            <Loader2 className="h-3 w-3 animate-spin" />
                          ) : (
                            <Upload className="h-3 w-3" />
                          )}
                          {isUploading ? "Uploading…" : "Upload"}
                        </button>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
