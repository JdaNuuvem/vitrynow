import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { pixBrCode } from "@meucardapio/shared-types";
import { PixKeyPayBox } from "./PixKeyPayBox";

describe("PixKeyPayBox (Pix pela chave da loja)", () => {
  const code = pixBrCode({ key: "+5521998765432", receiverName: "Loja do Teste", city: "Niteroi", amountCents: 4719, txid: "A1B2" });

  it("mostra o valor, quem recebe, o copia e cola e o QR; avisa que a loja confere", () => {
    render(<PixKeyPayBox pix={{ pixQrCode: code, receiverName: "Loja do Teste" }} totalCents={4719} code="A1B2" wide />);
    expect(screen.getByRole("heading", { name: /Pague R\$\s47,19 com Pix/ })).toBeTruthy();
    expect(screen.getByText(/Quem recebe: Loja do Teste/)).toBeTruthy();
    expect((screen.getByLabelText("Código Pix (copia e cola)") as HTMLTextAreaElement).value).toBe(code);
    expect(screen.getByRole("img", { name: "QR Code do Pix do pedido A1B2" })).toBeTruthy();
    expect(screen.getByText(/a loja confere o Pix/)).toBeTruthy();
  });
});
