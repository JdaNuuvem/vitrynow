import { PlatformPartnerDetail } from "@/features/plataforma/parceiros/PlatformPartners";

export default function PlatformPartnerRoute({ params }: { params: { id: string } }) {
  return <PlatformPartnerDetail key={params.id} id={params.id} />;
}
