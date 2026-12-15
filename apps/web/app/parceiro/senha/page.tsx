import { PartnerSetPassword } from "@/features/parceiro/PartnerSetPassword";

// Quem chega pelo link do convite ou de senha nova ainda não tem sessão.
export default function PartnerSetPasswordRoute() {
  return <PartnerSetPassword />;
}
