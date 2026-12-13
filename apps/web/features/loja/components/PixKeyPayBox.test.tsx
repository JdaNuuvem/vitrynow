import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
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

  it("comprovante obrigatório: o pop-up abre sozinho; enviar fecha o pop-up e avisa que o pedido foi para a loja", async () => {
    const onSendProof = vi.fn(async () => null);
    const { rerender } = render(<PixKeyPayBox pix={{ pixQrCode: code, receiverName: "Loja do Teste", proofRequired: true }} totalCents={4719} code="A1B2" wide onSendProof={onSendProof} />);
    const dialog = screen.getByRole("dialog", { name: "Envie o comprovante do Pix" });
    expect(within(dialog).getByText(/só vai para a loja depois do comprovante/)).toBeTruthy();
    const send = within(dialog).getByRole("button", { name: "Enviar comprovante" });
    expect((send as HTMLButtonElement).disabled).toBe(true);
    const file = new File(["%PDF-1.4"], "comprovante.pdf", { type: "application/pdf" });
    await userEvent.upload(within(dialog).getByLabelText(/Escolher foto ou PDF/), file);
    await userEvent.click(send);
    expect(onSendProof).toHaveBeenCalledWith(file);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    rerender(<PixKeyPayBox pix={{ pixQrCode: code, receiverName: "Loja do Teste", proofRequired: true }} totalCents={4719} code="A1B2" wide proofSent onSendProof={onSendProof} />);
    expect(screen.getByRole("status").textContent).toMatch(/Comprovante enviado/);
  });

  it("fechar o pop-up mantém o envio no bloco do Pix; erro da API aparece", async () => {
    const onSendProof = vi.fn(async () => "Envie uma foto (JPG, PNG ou WEBP) ou um PDF do comprovante.");
    render(<PixKeyPayBox pix={{ pixQrCode: code, receiverName: "Loja do Teste", proofRequired: true }} totalCents={4719} code="A1B2" wide onSendProof={onSendProof} />);
    await userEvent.click(screen.getByRole("button", { name: "Vou pagar primeiro" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(screen.getByText(/Falta o comprovante/)).toBeTruthy();
    await userEvent.upload(screen.getByLabelText(/Escolher foto ou PDF/), new File(["x"], "x.png", { type: "image/png" }));
    await userEvent.click(screen.getByRole("button", { name: "Enviar comprovante" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/JPG, PNG ou WEBP/);
  });
});
