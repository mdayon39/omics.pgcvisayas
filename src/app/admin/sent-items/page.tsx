"use client";

import { useEffect, useMemo, useState } from "react";
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
} from "firebase/firestore";
import { db } from "@/lib/firebase";
import { PermissionGuard } from "@/components/PermissionGuard";
import useAuth from "@/hooks/useAuth";
import { toast } from "sonner";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  AlertCircle,
  CheckCircle2,
  Clock3,
  Copy,
  Eye,
  Mail,
  RefreshCw,
  Trash2,
  X,
  XCircle,
} from "lucide-react";

type EmailCategory =
  | "Inquiry received"
  | "Update Regarding Your Inquiry (Service Not Offered)"
  | "Chat received"
  | "Charge slip received"
  | "Quotation available"
  | "Service report available"
  | "Service Report Received"
  | "Project Approval and Next Steps"
  | "Password recovery"
  | "Client broadcast"
  | "Other client email";

type EmailStatus = "Sent" | "Failed" | "Pending";

type SentEmail = {
  id: string;
  inquiryId: string;
  projectId: string;
  clientName: string;
  recipient: string;
  sentBy: string;
  subject: string;
  category: EmailCategory;
  status: EmailStatus;
  sentAt: Date;
  createdAt: Date;
  messageText: string;
  messageHtml: string;
  error?: string;
  searchText: string;
};

function toDate(value: any): Date {
  if (value?.toDate) return value.toDate();
  const date = value instanceof Date ? value : new Date(value || 0);
  return Number.isNaN(date.getTime()) ? new Date(0) : date;
}

function categorizeEmail(subject: string): EmailCategory {
  const normalized = subject.toLowerCase();
  if (normalized.includes("update regarding your inquiry")) {
    return "Update Regarding Your Inquiry (Service Not Offered)";
  }
  if (normalized.includes("inquiry")) return "Inquiry received";
  if (normalized.includes("chat") || normalized.includes("message")) {
    return "Chat received";
  }
  if (
    normalized.includes("billing") ||
    normalized.includes("invoice") ||
    normalized.includes("charge slip")
  ) {
    return "Charge slip received";
  }
  if (normalized.includes("quotation")) return "Quotation available";
  if (normalized.includes("confirmed service report receipt")) {
    return "Service Report Received";
  }
  if (normalized.includes("service report")) {
    return "Service report available";
  }
  if (normalized.includes("project approval and next steps")) {
    return "Project Approval and Next Steps";
  }
  if (normalized.includes("password") || normalized.includes("recovery")) {
    return "Password recovery";
  }
  return "Other client email";
}

function isClientFacingEmail(subject: string): boolean {
  const normalized = subject.toLowerCase();
  if (normalized.includes("email system test")) return false;
  if (normalized.includes("new receipt uploaded")) return false;
  if (normalized.includes("new ") && normalized.includes(" inquiry from ")) {
    return false;
  }
  return true;
}

function getStatus(data: Record<string, any>): EmailStatus {
  const state = String(
    data?.delivery?.state || data?.status || "",
  ).toUpperCase();
  if (state === "SUCCESS" || state === "SENT") return "Sent";
  if (state === "ERROR" || state === "FAILED" || state === "FAILURE") {
    return "Failed";
  }
  return "Pending";
}

function getKnownClientName(...values: unknown[]): string {
  for (const value of values) {
    if (typeof value !== "string") continue;
    const name = value.trim();
    if (
      name &&
      !["unknown", "unknown client", "valued client"].includes(
        name.toLowerCase(),
      )
    ) {
      return name;
    }
  }
  return "";
}

function getSentAt(data: Record<string, any>): Date {
  return toDate(
    data?.delivery?.endTime ||
      data?.delivery?.sentAt ||
      data?.sentAt ||
      data?.sent_at ||
      data?.createdAt ||
      data?.timestamp,
  );
}

function getProjectId(
  data: Record<string, any>,
  monitorEvent?: Record<string, any>,
): string {
  const directValue =
    data.projectId ||
    data.projectID ||
    data.projectPid ||
    data.pid ||
    data.project?.id ||
    data.project?.pid;
  if (typeof directValue === "string" && directValue.trim()) {
    return directValue.trim();
  }

  const sourceId =
    typeof monitorEvent?.sourceId === "string" ? monitorEvent.sourceId : "";
  const sourceProjectId = sourceId.includes(":")
    ? sourceId.slice(0, sourceId.indexOf(":")).trim()
    : sourceId.trim();
  return sourceProjectId || "";
}

function getSearchableText(value: unknown, seen = new Set<object>()): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
    return String(value);
  }
  if (value instanceof Date) return value.toISOString();
  if (typeof value === "object") {
    if (seen.has(value)) return "";
    seen.add(value);

    if (typeof (value as { toDate?: unknown }).toDate === "function") {
      const date = (value as { toDate: () => Date }).toDate();
      return date instanceof Date && !Number.isNaN(date.getTime())
        ? date.toISOString()
        : String(value);
    }

    if (Array.isArray(value)) {
      return value.map((item) => getSearchableText(item, seen)).join(" ");
    }

    return Object.entries(value)
      .map(([key, nestedValue]) => `${key} ${getSearchableText(nestedValue, seen)}`)
      .join(" ");
  }
  return "";
}

function formatDate(date: Date) {
  if (date.getTime() === 0) return "Unknown";
  return date.toLocaleString("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export default function SentItemsPage() {
  return (
    <PermissionGuard module="sentItems" action="view">
      <SentItemsContent />
    </PermissionGuard>
  );
}

function SentItemsContent() {
  const { adminInfo } = useAuth();
  const isSuperadmin =
    adminInfo?.role?.toLowerCase().replace(/[-_\s]/g, "") === "superadmin";
  const [emails, setEmails] = useState<SentEmail[]>([]);
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState<EmailCategory | "all">("all");
  const [status, setStatus] = useState<EmailStatus | "all">("all");
  const [includeBroadcastEmails, setIncludeBroadcastEmails] = useState(false);
  const [loading, setLoading] = useState(true);
  const [clearing, setClearing] = useState(false);
  const [selectedEmailIds, setSelectedEmailIds] = useState<Set<string>>(
    new Set(),
  );
  const [viewingEmail, setViewingEmail] = useState<SentEmail | null>(null);

  const handleCopy = async (value: string, label: string) => {
    if (!value || value === "—") return;

    try {
      await navigator.clipboard.writeText(value);
      toast.success(`${label} copied to clipboard`);
    } catch (error) {
      console.error(`Failed to copy ${label.toLowerCase()}:`, error);
      toast.error(`Could not copy ${label.toLowerCase()}`);
    }
  };

  useEffect(() => {
    let clientsByEmailPromise: Promise<Map<string, Record<string, any>>> | null =
      null;
    let monitorEventsByMailPromise:
      | Promise<Map<string, Record<string, any>>>
      | null = null;
    const getClientsByEmail = () => {
      if (!clientsByEmailPromise) {
        clientsByEmailPromise = getDocs(collection(db, "clients"))
          .then((clientsSnapshot) => {
            const clientsByEmail = new Map<string, Record<string, any>>();
            clientsSnapshot.forEach((clientDoc) => {
              const clientData = clientDoc.data();
              const email = String(clientData.email || "")
                .trim()
                .toLowerCase();
              if (email && !clientsByEmail.has(email)) {
                clientsByEmail.set(email, clientData);
              }
            });
            return clientsByEmail;
          })
          .catch((error) => {
            console.error("Failed to load clients for sent email names:", error);
            return new Map<string, Record<string, any>>();
          });
      }
      return clientsByEmailPromise;
    };

    const getMonitorEventsByMail = () => {
      if (!monitorEventsByMailPromise) {
        monitorEventsByMailPromise = getDocs(
          collection(db, "emailMonitoringEvents"),
        )
          .then((snapshot) => {
            const eventsByMail = new Map<string, Record<string, any>>();
            snapshot.forEach((eventDoc) => {
              const eventData = eventDoc.data();
              if (eventData.mailDocumentId) {
                eventsByMail.set(
                  String(eventData.mailDocumentId),
                  eventData,
                );
              }
            });
            return eventsByMail;
          })
          .catch((error) => {
            console.error(
              "Failed to load email monitoring metadata for sent items:",
              error,
            );
            return new Map<string, Record<string, any>>();
          });
      }
      return monitorEventsByMailPromise;
    };

    const unsubscribe = onSnapshot(
      collection(db, "mail"),
      async (snapshot) => {
        const inquiriesByEmail = new Map<string, Record<string, any>>();
        const hasEmailOnlyRecord = snapshot.docs.some(
          (mailDoc) => !mailDoc.data().inquiryId,
        );
        if (hasEmailOnlyRecord) {
          const inquiriesSnapshot = await getDocs(collection(db, "inquiries"));
          inquiriesSnapshot.forEach((inquiryDoc) => {
            const inquiryData = inquiryDoc.data();
            const email = String(inquiryData.email || "")
              .trim()
              .toLowerCase();
            if (email && !inquiriesByEmail.has(email)) {
              inquiriesByEmail.set(email, inquiryData);
            }
          });
        }

        const records = await Promise.all(
          snapshot.docs.map(async (mailDoc) => {
            const data = mailDoc.data();
            const monitorEvent = (await getMonitorEventsByMail()).get(mailDoc.id);
            const rawRecipients =
              data.to || data.recipientEmail || data.email || data.recipient;
            const recipients = Array.isArray(rawRecipients)
              ? rawRecipients
              : rawRecipients
                ? [rawRecipients]
                : [];
            const message = data.message || {};
            const subject = String(
              message.subject || data.subject || "No subject",
            );
            const inquiryId = String(data.inquiryId || "");
            const recipient = recipients.map(String).join(", ");
            const recipientEmail = String(recipients[0] || "")
              .trim()
              .toLowerCase();
            let inquiryData: Record<string, any> | null = null;
            if (inquiryId) {
              const inquirySnap = await getDoc(doc(db, "inquiries", inquiryId));
              inquiryData = inquirySnap.exists() ? inquirySnap.data() : null;
            } else if (recipientEmail) {
              inquiryData = inquiriesByEmail.get(recipientEmail) || null;
            }
            const knownName = getKnownClientName(
              data.clientName,
              data.client_name,
              inquiryData?.name,
              inquiryData?.fullName,
              inquiryData?.clientName,
            );
            const clientData =
              !knownName && recipientEmail
                ? (await getClientsByEmail()).get(recipientEmail)
                : null;
            const clientName =
              knownName ||
              getKnownClientName(clientData?.name, clientData?.fullName) ||
              "Unknown client";
            const senderName = getKnownClientName(
              data.senderName,
              data.triggeredByName,
              data.createdByName,
            );
            const sentBy =
              senderName ||
              getKnownClientName(
                data.senderEmail,
                data.triggeredByEmail,
                data.createdByEmail,
                monitorEvent?.triggeredByEmail,
              ) ||
              "Not recorded";
            const projectId = getProjectId(data, monitorEvent);
            const searchText = getSearchableText({
              ...data,
              message,
              recipients,
              subject,
              clientName,
              recipient,
              sentBy,
              projectId,
            }).toLowerCase();

            return {
              id: mailDoc.id,
              inquiryId,
              projectId,
              clientName,
              recipient: recipient || "Unknown recipient",
              sentBy,
              subject,
              category: data.broadcastId
                ? "Client broadcast"
                : categorizeEmail(subject),
              status: getStatus(data),
              sentAt: getSentAt(data),
              createdAt: toDate(data.createdAt || data.timestamp),
              messageText: String(message.text || ""),
              messageHtml: String(message.html || ""),
              error: data.delivery?.error || data.error,
              searchText,
            } satisfies SentEmail;
          })
        );
        const filteredRecords = records
          .filter((email) => isClientFacingEmail(email.subject))
          .sort(
            (left, right) => right.sentAt.getTime() - left.sentAt.getTime(),
          );

        setEmails(filteredRecords);
        setLoading(false);
      },
      (error) => {
        console.error("Failed to load sent email records:", error);
        setLoading(false);
      },
    );

    return unsubscribe;
  }, []);

  const emailsForDisplay = useMemo(
    () =>
      includeBroadcastEmails
        ? emails
        : emails.filter((email) => email.category !== "Client broadcast"),
    [emails, includeBroadcastEmails],
  );

  const filteredEmails = useMemo(() => {
    const normalizedSearch = search.trim().toLowerCase();
    return emailsForDisplay.filter((email) => {
      const matchesCategory = category === "all" || email.category === category;
      const matchesStatus = status === "all" || email.status === status;
      const matchesSearch =
        !normalizedSearch ||
        email.searchText.includes(normalizedSearch);
      return matchesCategory && matchesStatus && matchesSearch;
    });
  }, [emailsForDisplay, search, category, status]);

  const counts = {
    Sent: emailsForDisplay.filter((email) => email.status === "Sent").length,
    Pending: emailsForDisplay.filter((email) => email.status === "Pending").length,
    Failed: emailsForDisplay.filter((email) => email.status === "Failed").length,
  };

  const clearPendingAndFailed = async () => {
    if (!isSuperadmin) return;

    const removableEmails = emailsForDisplay.filter(
      (email) => email.status === "Pending" || email.status === "Failed",
    );

    if (removableEmails.length === 0) return;
    if (
      !window.confirm(
        `Permanently delete ${removableEmails.length} pending or failed email record${removableEmails.length === 1 ? "" : "s"}?`,
      )
    ) {
      return;
    }

    setClearing(true);
    try {
      await Promise.all(
        removableEmails.map((email) => deleteDoc(doc(db, "mail", email.id))),
      );
    } catch (error) {
      console.error("Failed to clear pending and failed email records:", error);
      window.alert(
        "Some email records could not be deleted. Please try again.",
      );
    } finally {
      setClearing(false);
    }
  };

  const selectableEmails = emailsForDisplay.filter(
    (email) => email.status === "Pending" || email.status === "Failed",
  );
  const selectedEmails = emailsForDisplay.filter((email) =>
    selectedEmailIds.has(email.id),
  );

  const toggleEmailSelection = (email: SentEmail) => {
    if (!isSuperadmin) return;
    setSelectedEmailIds((current) => {
      const next = new Set(current);
      if (next.has(email.id)) next.delete(email.id);
      else next.add(email.id);
      return next;
    });
  };

  const toggleAllVisibleSelection = () => {
    if (!isSuperadmin) return;
    const visibleSelectableIds = filteredEmails.map((email) => email.id);
    const allSelected = visibleSelectableIds.every((id) =>
      selectedEmailIds.has(id),
    );

    setSelectedEmailIds((current) => {
      const next = new Set(current);
      visibleSelectableIds.forEach((id) => {
        if (allSelected) next.delete(id);
        else next.add(id);
      });
      return next;
    });
  };

  const deleteSelectedEmails = async () => {
    if (!isSuperadmin || selectedEmails.length === 0) return;
    if (
      !window.confirm(
        `Permanently delete ${selectedEmails.length} selected email record${selectedEmails.length === 1 ? "" : "s"}?`,
      )
    ) {
      return;
    }

    setClearing(true);
    try {
      await Promise.all(
        selectedEmails.map((email) => deleteDoc(doc(db, "mail", email.id))),
      );
      setSelectedEmailIds(new Set());
    } catch (error) {
      console.error("Failed to delete selected email records:", error);
      window.alert(
        "Some selected email records could not be deleted. Please try again.",
      );
    } finally {
      setClearing(false);
    }
  };

  return (
    <div className="container mx-auto space-y-6 p-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h1 className="text-3xl font-bold">Sent Items</h1>
          <p className="mt-1 text-muted-foreground">
            Monitor automated client email delivery from the mail queue.
          </p>
        </div>
        {isSuperadmin && (
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={deleteSelectedEmails}
              disabled={clearing || selectedEmails.length === 0}
              className="inline-flex h-9 items-center justify-center gap-2 rounded-md border border-red-200 px-3 text-sm font-medium text-red-700 transition-colors hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-50"
              title="Permanently delete selected email records"
            >
              {clearing ? (
                <RefreshCw className="h-4 w-4 animate-spin" />
              ) : (
                <Trash2 className="h-4 w-4" />
              )}
              Delete selected ({selectedEmails.length})
            </button>
            <button
              type="button"
              onClick={clearPendingAndFailed}
              disabled={clearing || selectableEmails.length === 0}
              className="inline-flex h-9 items-center justify-center gap-2 rounded-md border border-red-200 px-3 text-sm font-medium text-red-700 transition-colors hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-50"
              title="Permanently delete all pending and failed email records"
            >
              <Trash2 className="h-4 w-4" />
              Clear all pending and failed
            </button>
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Card className="flex items-center gap-3 p-4">
          <CheckCircle2 className="h-5 w-5 text-emerald-600" />
          <div>
            <p className="text-xs text-muted-foreground">Sent</p>
            <p className="text-xl font-bold">{counts.Sent}</p>
          </div>
        </Card>
        <Card className="flex items-center gap-3 p-4">
          <Clock3 className="h-5 w-5 text-amber-600" />
          <div>
            <p className="text-xs text-muted-foreground">Pending</p>
            <p className="text-xl font-bold">{counts.Pending}</p>
          </div>
        </Card>
        <Card className="flex items-center gap-3 p-4">
          <XCircle className="h-5 w-5 text-red-600" />
          <div>
            <p className="text-xs text-muted-foreground">Failed</p>
            <p className="text-xl font-bold">{counts.Failed}</p>
          </div>
        </Card>
      </div>

      <Card className="p-4">
        <div className="flex flex-wrap gap-3">
          <Input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search all email fields (email, project, quotation, charge slip...)"
            className="max-w-sm"
          />
          {(search || category !== "all" || status !== "all") && (
            <button
              type="button"
              onClick={() => {
                setSearch("");
                setCategory("all");
                setStatus("all");
              }}
              className="inline-flex h-10 items-center gap-1.5 rounded-md border border-slate-200 px-3 text-sm font-medium text-slate-600 transition-colors hover:bg-slate-50 hover:text-slate-900"
              aria-label="Clear sent items search and filters"
              title="Clear search and filters"
            >
              <X className="h-4 w-4" />
              Clear
            </button>
          )}
          <Select
            value={category}
            onValueChange={(value) => {
              const nextCategory = value as EmailCategory | "all";
              setCategory(nextCategory);
              if (nextCategory === "Client broadcast") {
                setIncludeBroadcastEmails(true);
              }
            }}
          >
            <SelectTrigger className="w-[220px]">
              <SelectValue placeholder="Category" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All categories</SelectItem>
              <SelectItem value="Inquiry received">Inquiry received</SelectItem>
              <SelectItem value="Update Regarding Your Inquiry (Service Not Offered)">
                Update Regarding Your Inquiry (Service Not Offered)
              </SelectItem>
              <SelectItem value="Chat received">Chat received</SelectItem>
              <SelectItem value="Charge slip received">
                Charge slip received
              </SelectItem>
              <SelectItem value="Quotation available">
                Quotation available
              </SelectItem>
              <SelectItem value="Service report available">
                Service report available
              </SelectItem>
              <SelectItem value="Service Report Received">
                Service Report Received
              </SelectItem>
              <SelectItem value="Project Approval and Next Steps">
                Project Approval and Next Steps
              </SelectItem>
              <SelectItem value="Password recovery">
                Password recovery
              </SelectItem>
              {includeBroadcastEmails && (
                <SelectItem value="Client broadcast">
                  Client broadcast
                </SelectItem>
              )}
              <SelectItem value="Other client email">
                Other client email
              </SelectItem>
            </SelectContent>
          </Select>
          <div className="flex items-center gap-2 rounded-md border px-3">
            <Switch
              id="include-broadcast-emails"
              checked={includeBroadcastEmails}
              onCheckedChange={(checked) => {
                setIncludeBroadcastEmails(checked);
                if (!checked && category === "Client broadcast") {
                  setCategory("all");
                }
                if (!checked) {
                  setSelectedEmailIds((current) => {
                    const next = new Set(current);
                    emails
                      .filter((email) => email.category === "Client broadcast")
                      .forEach((email) => next.delete(email.id));
                    return next;
                  });
                }
              }}
            />
            <Label
              htmlFor="include-broadcast-emails"
              className="cursor-pointer whitespace-nowrap text-sm"
            >
              Include broadcast emails
            </Label>
          </div>
          <Select
            value={status}
            onValueChange={(value) => setStatus(value as EmailStatus | "all")}
          >
            <SelectTrigger className="w-[150px]">
              <SelectValue placeholder="Status" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All statuses</SelectItem>
              <SelectItem value="Sent">Sent</SelectItem>
              <SelectItem value="Pending">Pending</SelectItem>
              <SelectItem value="Failed">Failed</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </Card>

      <Card className="overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full table-fixed text-sm">
            <thead className="border-b bg-slate-50 text-left text-xs uppercase tracking-wide text-muted-foreground">
              <tr>
                {isSuperadmin && (
                  <th className="w-[48px] px-4 py-3">
                    <input
                      type="checkbox"
                      aria-label="Select all visible emails"
                      checked={
                        filteredEmails.length > 0 &&
                        filteredEmails.every((email) =>
                          selectedEmailIds.has(email.id),
                        )
                      }
                      onChange={toggleAllVisibleSelection}
                    />
                  </th>
                )}
                <th className="w-[150px] px-4 py-3">Sent date and time</th>
                <th className="w-[150px] px-4 py-3">Inquiry ID</th>
                <th className="w-[200px] px-4 py-3">Client name</th>
                <th className="w-[220px] px-4 py-3">Recipient</th>
                {includeBroadcastEmails && (
                  <th className="w-[200px] px-4 py-3">Sent by</th>
                )}
                <th className="w-[150px] px-4 py-3">Project ID</th>
                <th className="w-[180px] px-4 py-3">Category</th>
                <th className="px-4 py-3">Subject</th>
                <th className="w-[150px] px-4 py-3">Status</th>
                <th className="w-[100px] px-4 py-3">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {loading ? (
                <tr>
                  <td
                    colSpan={
                      isSuperadmin
                        ? includeBroadcastEmails
                          ? 11
                          : 10
                        : includeBroadcastEmails
                          ? 10
                          : 9
                    }
                    className="h-32 text-center"
                  >
                    <RefreshCw className="mr-2 inline h-4 w-4 animate-spin" />
                    Loading email records...
                  </td>
                </tr>
              ) : filteredEmails.length === 0 ? (
                <tr>
                  <td
                    colSpan={
                      isSuperadmin
                        ? includeBroadcastEmails
                          ? 11
                          : 10
                        : includeBroadcastEmails
                          ? 10
                          : 9
                    }
                    className="h-32 text-center text-muted-foreground"
                  >
                    <Mail className="mr-2 inline h-4 w-4" />
                    No email records found.
                  </td>
                </tr>
              ) : (
                filteredEmails.map((email) => (
                  <tr key={email.id} className="h-16 hover:bg-slate-50">
                    {isSuperadmin && (
                      <td className="px-4 py-3">
                        <input
                          type="checkbox"
                          aria-label={`Select email to ${email.recipient}`}
                          checked={selectedEmailIds.has(email.id)}
                          disabled={clearing}
                          onChange={() => toggleEmailSelection(email)}
                        />
                      </td>
                    )}
                    <td
                      className="truncate whitespace-nowrap px-4 py-3 text-xs text-muted-foreground"
                      title={formatDate(email.sentAt)}
                    >
                      {formatDate(email.sentAt)}
                    </td>
                    <td
                      className="px-4 py-3 font-mono text-xs"
                      title={email.inquiryId || "No inquiry ID"}
                    >
                      <div className="flex min-w-0 items-center gap-1.5">
                        {email.inquiryId && (
                          <button
                            type="button"
                            onClick={() => handleCopy(email.inquiryId, "Inquiry ID")}
                            aria-label={`Copy inquiry ID ${email.inquiryId}`}
                            title="Copy inquiry ID"
                            className="shrink-0 rounded p-1 text-slate-400 transition-colors hover:bg-slate-100 hover:text-[#166FB5]"
                          >
                            <Copy className="h-3.5 w-3.5" />
                          </button>
                        )}
                        <span className="truncate">
                          {email.inquiryId || "—"}
                        </span>
                      </div>
                    </td>
                    <td
                      className="px-4 py-3 text-xs font-medium"
                      title={email.clientName}
                    >
                      <div className="flex min-w-0 items-center gap-1.5">
                        {email.clientName && (
                          <button
                            type="button"
                            onClick={() => handleCopy(email.clientName, "Name")}
                            aria-label={`Copy name ${email.clientName}`}
                            title="Copy name"
                            className="shrink-0 rounded p-1 text-slate-400 transition-colors hover:bg-slate-100 hover:text-[#166FB5]"
                          >
                            <Copy className="h-3.5 w-3.5" />
                          </button>
                        )}
                        <span className="truncate">{email.clientName}</span>
                      </div>
                    </td>
                    <td
                      className="px-4 py-3 text-xs font-medium"
                      title={email.recipient}
                    >
                      <div className="flex min-w-0 items-center gap-1.5">
                        {email.recipient && (
                          <button
                            type="button"
                            onClick={() => handleCopy(email.recipient, "Email")}
                            aria-label={`Copy email ${email.recipient}`}
                            title="Copy email"
                            className="shrink-0 rounded p-1 text-slate-400 transition-colors hover:bg-slate-100 hover:text-[#166FB5]"
                          >
                            <Copy className="h-3.5 w-3.5" />
                          </button>
                        )}
                        <span className="truncate">{email.recipient}</span>
                      </div>
                    </td>
                    {includeBroadcastEmails && (
                      <td
                        className="truncate px-4 py-3 text-xs"
                        title={email.sentBy}
                      >
                        {email.sentBy}
                      </td>
                    )}
                    <td className="px-4 py-3 font-mono text-xs">
                      <div className="flex min-w-0 items-center gap-1.5">
                        {email.projectId && (
                          <button
                            type="button"
                            onClick={() => handleCopy(email.projectId, "Project ID")}
                            aria-label={`Copy project ID ${email.projectId}`}
                            title="Copy project ID"
                            className="shrink-0 rounded p-1 text-slate-400 transition-colors hover:bg-slate-100 hover:text-[#166FB5]"
                          >
                            <Copy className="h-3.5 w-3.5" />
                          </button>
                        )}
                        <span className="truncate">{email.projectId || "—"}</span>
                      </div>
                    </td>
                    <td className="truncate px-4 py-3" title={email.category}>
                      <Badge variant="outline" className="max-w-full truncate">
                        {email.category}
                      </Badge>
                    </td>
                    <td
                      className="truncate px-4 py-3 text-xs"
                      title={email.subject}
                    >
                      {email.subject}
                    </td>
                    <td className="truncate px-4 py-3">
                      <Badge
                        className={
                          email.status === "Sent"
                            ? "bg-emerald-100 text-emerald-800"
                            : email.status === "Failed"
                              ? "bg-red-100 text-red-800"
                              : "bg-amber-100 text-amber-800"
                        }
                      >
                        {email.status === "Sent" ? (
                          <CheckCircle2 className="mr-1 h-3 w-3" />
                        ) : email.status === "Failed" ? (
                          <AlertCircle className="mr-1 h-3 w-3" />
                        ) : (
                          <Clock3 className="mr-1 h-3 w-3" />
                        )}
                        {email.status}
                      </Badge>
                      {email.error && (
                        <p
                          className="truncate text-[10px] text-red-600"
                          title={String(email.error)}
                        >
                          {String(email.error)}
                        </p>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <button
                        type="button"
                        onClick={() => setViewingEmail(email)}
                        className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 hover:text-[#166FB5]"
                        title="View email message"
                      >
                        <Eye className="h-3.5 w-3.5" />
                        View
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </Card>
      <Dialog
        open={Boolean(viewingEmail)}
        onOpenChange={(open) => {
          if (!open) setViewingEmail(null);
        }}
      >
        <DialogContent className="max-h-[90vh] max-w-4xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{viewingEmail?.subject || "Email message"}</DialogTitle>
            <DialogDescription>
              To: {viewingEmail?.recipient || "Unknown recipient"}
              {" | Sent by: "}
              {viewingEmail?.sentBy || "Not recorded"}
              {viewingEmail?.projectId
                ? ` | Project ID: ${viewingEmail.projectId}`
                : ""}
              {viewingEmail ? ` | ${formatDate(viewingEmail.sentAt)}` : ""}
            </DialogDescription>
          </DialogHeader>
          {viewingEmail?.messageHtml ? (
            <iframe
              title="Email message preview"
              srcDoc={viewingEmail.messageHtml}
              sandbox="allow-popups allow-popups-to-escape-sandbox"
              className="h-[60vh] w-full rounded-md border bg-white"
            />
          ) : (
            <pre className="max-h-[60vh] overflow-auto whitespace-pre-wrap rounded-md border bg-slate-50 p-4 text-sm text-slate-700">
              {viewingEmail?.messageText || "No email message content available."}
            </pre>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
