import { PageHeader } from "@/components/dashboard/PageHeader";
import { useAssocProfile } from "@/api/queries";
import LogoTab from "./LogoTab";

interface Props {
  assocId?: string;
  assocName?: string;
}

export default function LogoPage({ assocId, assocName }: Props) {
  const { data: profile } = useAssocProfile(assocId);
  return (
    <div>
      <PageHeader title="الشعار المتحرك" description="صمّم شعاراً متحركاً لاستخدامه في الفيديوهات والمحتوى" />
      <LogoTab
        assocId={assocId ?? "guest"}
        assocName={assocName ?? "الجمعية"}
        initialLogoUrl={profile?.logo_url ?? undefined}
      />
    </div>
  );
}
