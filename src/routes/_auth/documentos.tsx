import { createFileRoute, Link, useNavigate, useLocation } from "@tanstack/react-router";
import { z } from "zod";
import { useMemo, useState, useEffect } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, FolderOpen, Plus } from "lucide-react";
import { toast } from "sonner";
import { AppShell } from "@/components/layout/AppShell";
import { LoadingSpinner } from "@/components/common/LoadingSpinner";

const BRAND_GRADIENT =
  "linear-gradient(135deg, #4F46E5 0%, #7C3AED 50%, #EC4899 100%)";
const BRAND_SHADOW =
  "0 8px 18px -8px rgba(79,70,229,0.45), 0 3px 8px -3px rgba(236,72,153,0.25)";
import { useAuth } from "@/hooks/useAuth";
import { listChildren } from "@/services/children.service";
import {
  addChildDocuments,
  deleteUnifiedDocument,
  listAllDocuments,
  type UnifiedDocument,
} from "@/services/documents.service";
import {
  DocumentFilters,
  type CategoryFilter,
} from "@/components/documents/DocumentFilters";
import { DocumentCard } from "@/components/documents/DocumentCard";
import { AddChildDocumentDialog } from "@/components/documents/AddChildDocumentDialog";
import { EmptyDocuments } from "@/components/documents/EmptyDocuments";
import { DeleteAttachmentDialog } from "@/components/attachments/DeleteAttachmentDialog";
import { track } from "@/lib/analytics";
import { usePlan } from "@/services/subscription.service";
import { useUpgrade } from "@/components/premium/PremiumGate";
import { UsageBar } from "@/components/premium/UsageBar";

export const Route = createFileRoute("/_auth/documentos")({
  head: () => ({
    meta: [{ title: "Documentos — TEAmo" }],
  }),
  validateSearch: z.object({
    childId: z.string().optional(),
  }).parse,
  component: DocumentosPage,
});

function DocumentosPage() {
  const { user } = useAuth();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const location = useLocation();
  const { isParentPremium, parentLimits } = usePlan();
  const { openUpgrade } = useUpgrade();

  useEffect(() => {
    track("module.open", { module: "documentos", route: "/documentos" });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Pré-seleciona filtro de criança quando vem do atalho do dashboard
  const [childFilter, setChildFilter] = useState<string>(
    () => new URLSearchParams(location.search).get("childId") ?? "all",
  );
  // Também abre o addOpen com aquela criança pré-selecionada
  const [addDefaultChildId] = useState<string | undefined>(
    () => new URLSearchParams(location.search).get("childId") ?? undefined,
  );
  useEffect(() => {
    if (new URLSearchParams(location.search).get("childId")) {
      void navigate({ to: "/documentos", replace: true });
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>("all");

  const [addOpen, setAddOpen] = useState(false);
  const [deleting, setDeleting] = useState<UnifiedDocument | null>(null);

  const childrenQuery = useQuery({
    queryKey: ["children"],
    queryFn: listChildren,
    enabled: !!user,
  });

  const documentsQuery = useQuery({
    queryKey: ["documents-all"],
    queryFn: listAllDocuments,
    enabled: !!user,
  });

  const addMutation = useMutation({
    mutationFn: (vars: { childId: string; files: File[]; title?: string; category?: string; categoryDescription?: string }) =>
      addChildDocuments(user!.id, vars.childId, vars.files, vars.title, vars.category, vars.categoryDescription),
    onSuccess: ({ success, failed }) => {
      if (success > 0) {
        track("document.upload", {
          module: "documentos",
          properties: { count: success },
        });
        toast.success(
          success === 1
            ? "Documento enviado."
            : `${success} documentos enviados.`,
        );
        qc.invalidateQueries({ queryKey: ["documents-all"] });
        qc.invalidateQueries({ queryKey: ["child-attachments"] });
      }
      // Backstop: o trigger do banco bloqueia o 2º documento no free.
      if (failed.some((f) => f.error.includes("PREMIUM_REQUIRED"))) {
        setAddOpen(false);
        openUpgrade("documentos");
        return;
      }
      for (const f of failed) {
        toast.error(`${f.name}: ${f.error}`);
      }
      if (failed.length === 0) {
        setAddOpen(false);
      }
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (doc: UnifiedDocument) => deleteUnifiedDocument(doc),
    onSuccess: (_, doc) => {
      toast.success("Documento removido.");
      qc.invalidateQueries({ queryKey: ["documents-all"] });
      if (doc.source === "child") {
        qc.invalidateQueries({ queryKey: ["child-attachments", doc.child_id] });
      } else if (doc.record_id) {
        qc.invalidateQueries({
          queryKey: ["record-attachments", doc.record_id],
        });
        qc.invalidateQueries({
          queryKey: ["record-attachments-count", doc.record_id],
        });
      }
      setDeleting(null);
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const documents = documentsQuery.data ?? [];
  const childrenList = childrenQuery.data ?? [];

  // Gate freemium do responsável: free = 1 documento (conta só anexos de criança).
  const childDocCount = documents.filter((d) => d.source === "child").length;
  const atDocLimit = !isParentPremium && childDocCount >= parentLimits.documents;
  const handleAddDoc = () => {
    if (atDocLimit) {
      openUpgrade("documentos");
      return;
    }
    setAddOpen(true);
  };

  const filtered = useMemo(() => {
    return documents.filter((d) => {
      if (childFilter !== "all" && d.child_id !== childFilter) return false;
      if (categoryFilter !== "all") {
        // Documentos de criança filtram pela coluna category; anexos de registro não têm categoria própria
        if (d.source === "child" && d.category !== categoryFilter) return false;
        if (d.source === "record") return false; // não participam do filtro de categoria
      }
      return true;
    });
  }, [documents, childFilter, categoryFilter]);

  const isLoading = childrenQuery.isLoading || documentsQuery.isLoading;

  if (isLoading) {
    return (
      <AppShell>
        <LoadingSpinner />
      </AppShell>
    );
  }

  const hasAny = documents.length > 0;
  const hasChildren = childrenList.length > 0;

  return (
    <AppShell>
      <div className="mb-5">
        <Link
          to="/dashboard"
          className="relative tap-area inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="h-4 w-4" strokeWidth={1.75} />
          Voltar ao início
        </Link>
      </div>

      <header className="mb-6 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[14px]"
            style={{ background: "#F3E8FF" }}
          >
            <FolderOpen className="h-5 w-5" style={{ color: "#7C3AED" }} strokeWidth={1.75} />
          </div>
          <div>
            <h1 className="text-[19px] font-bold text-foreground leading-tight">
              Documentos
            </h1>
            <p className="text-xs text-muted-foreground">
              Laudos, relatórios e anexos — em um só lugar.
            </p>
          </div>
        </div>
        {hasChildren && (
          <button
            aria-label="Adicionar documento"
            type="button"
            onClick={handleAddDoc}
            className="relative tap-area flex h-9 shrink-0 items-center gap-1.5 rounded-[10px] px-4 text-sm font-semibold text-white"
            style={{ background: BRAND_GRADIENT, boxShadow: BRAND_SHADOW }}
          >
            <Plus className="h-4 w-4" strokeWidth={2.5} />
            <span className="hidden sm:inline">Adicionar</span>
          </button>
        )}
      </header>

      {/* Indicador de uso (plano gratuito do responsável) */}
      {!isParentPremium && hasChildren && (
        <UsageBar
          used={childDocCount}
          total={parentLimits.documents}
          noun={["documento", "documentos"]}
          onUpgrade={() => openUpgrade("documentos")}
        />
      )}

      {hasAny && (
        <div className="mb-6">
          <DocumentFilters
            childrenList={childrenList}
            childFilter={childFilter}
            onChildChange={setChildFilter}
            categoryFilter={categoryFilter}
            onCategoryChange={setCategoryFilter}
          />
        </div>
      )}

      {!hasAny ? (
        <EmptyDocuments
          hasChildren={hasChildren}
          onAdd={handleAddDoc}
        />
      ) : filtered.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border bg-card p-8 text-center text-sm text-muted-foreground">
          Nenhum documento encontrado para os filtros selecionados.
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
          {filtered.map((doc) => (
            <DocumentCard
              key={`${doc.source}-${doc.id}`}
              doc={doc}
              onDelete={(d) => setDeleting(d)}
              deleting={
                deleteMutation.isPending && deleting?.id === doc.id
              }
            />
          ))}
        </div>
      )}

      <AddChildDocumentDialog
        open={addOpen}
        onOpenChange={setAddOpen}
        childrenList={childrenList}
        defaultChildId={addDefaultChildId}
        onConfirm={async (childId, files, title, category, categoryDescription) => {
          await addMutation.mutateAsync({ childId, files, title, category, categoryDescription });
        }}
        submitting={addMutation.isPending}
      />

      <DeleteAttachmentDialog
        open={!!deleting}
        fileName={deleting?.file_name}
        onOpenChange={(o) => {
          if (!o) setDeleting(null);
        }}
        onConfirm={() => deleting && deleteMutation.mutate(deleting)}
        loading={deleteMutation.isPending}
      />
    </AppShell>
  );
}
