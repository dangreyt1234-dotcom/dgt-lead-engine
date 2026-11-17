import { CsvImport } from "@/components/app/csv-import";
import { ErrorPanel, PageHeader, PageSkeleton, Panel, ReadOnlyNote } from "@/components/app/bits";
import { useWorkspace } from "@/lib/api";

export default function Migration() {
  const { ws, isLoading, error, refetch, canEdit } = useWorkspace();
  if (isLoading) return <PageSkeleton />;
  if (error || !ws) return <ErrorPanel error={error} onRetry={() => refetch()} />;
  return (
    <>
      <PageHeader eyebrow="One-off" title="Legacy migration">Bring records over from an older spreadsheet or tool. Rows are tagged as legacy in their provenance and still go through review.</PageHeader>
      {!canEdit && <div className="mb-4"><ReadOnlyNote /></div>}
      <div className="grid gap-6 lg:grid-cols-[1.4fr_1fr]">
        <Panel title="Legacy CSV import"><CsvImport legacy disabled={!canEdit} /></Panel>
        <Panel title="Before you import">
          <ul className="space-y-3 text-sm text-foreground/85">
            <li>Remove named personal contacts. Keep only general business inboxes, or leave email blank.</li>
            <li>Drop any rows you cannot trace to a source. Provenance is recorded for every row.</li>
            <li>Suppressed addresses are skipped automatically and reported in the dry run.</li>
            <li>Duplicates of existing records are skipped, not merged.</li>
            <li>Nothing is saved until you type IMPORT after a successful dry run.</li>
          </ul>
        </Panel>
      </div>
    </>
  );
}
