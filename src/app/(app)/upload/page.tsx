import { requireRole } from "@/lib/auth";
import { PageHeader } from "@/components/ui";
import { UploadForm } from "./upload-form";

export default async function UploadPage() {
  const profile = await requireRole(["admin", "reviewer", "manager", "finance"]);
  return (
    <>
      <PageHeader
        title="Upload a document"
        subtitle="Invoices and credit notes only · PDF, PNG, JPEG or WebP · up to 10 MB"
      />
      <UploadForm userId={profile.id} />
    </>
  );
}
