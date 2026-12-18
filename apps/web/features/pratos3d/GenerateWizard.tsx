"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { DISH3D_MAX_PHOTO_BYTES, DISH3D_MAX_PHOTOS, DISH3D_SIZE_MAX_CM, DISH3D_SIZE_MIN_CM } from "@meucardapio/shared-types";
import type { Dish3dProductRow } from "@/core/domain/dish3d";
import { dish3dApi } from "@/core/gateways/http/dish3d";
import { Button, StateMessage } from "@/shared/design/components";
import { Icon } from "@/shared/icons/Icon";

// GERAR 3D em 3 passos guiados: 1) fotos (com os ângulos sugeridos), 2) tamanho real, 3) conferir custo e enviar.
// Depois do envio, uma tela final explica que dá para sair e onde acompanhar. Mesma chamada de antes (dish3dApi.generate).

const ACCEPT = ["image/jpeg", "image/png", "image/webp"];
const STEPS = ["Fotos", "Tamanho", "Confirmar"] as const;

/** Ângulos sugeridos, na ordem em que valem mais. Desenho simples: o prato visto do jeito que a câmera deve ficar. */
type AngleView = "top" | "diag" | "side" | "back" | "sideBack";
export const ANGLES: { title: string; hint: string; view: AngleView }[] = [
  { title: "De cima", hint: "Celular deitado, bem em cima do prato.", view: "top" },
  { title: "Na diagonal", hint: "Como quem vai comer, meio de lado.", view: "diag" },
  { title: "De lado", hint: "Na altura da mesa, de frente.", view: "side" },
  { title: "Do outro lado", hint: "Gire o prato e repita a diagonal.", view: "back" },
  { title: "De lado, do outro lado", hint: "Gire o prato e repita a foto na altura da mesa.", view: "sideBack" },
];

function AngleArt({ view }: { view: AngleView }) {
  // traço com currentColor: segue o tema (claro/escuro), sem cor fixa
  const plate = {
    top: <><circle cx="32" cy="30" r="18" /><circle cx="32" cy="30" r="10" /></>,
    diag: <><ellipse cx="32" cy="34" rx="20" ry="9" /><path d="M20 33c3-8 21-8 24 0" /></>,
    side: <><path d="M12 38h40" /><path d="M18 38c2-9 26-9 28 0" /></>,
    back: <><ellipse cx="32" cy="34" rx="20" ry="9" /><path d="M20 33c3-8 21-8 24 0" /><path d="M48 14a14 14 0 0 1 6 10" /><path d="M54 24l-1-5 -4 2" /></>,
    sideBack: <><path d="M12 38h40" /><path d="M18 38c2-9 26-9 28 0" /><path d="M48 14a14 14 0 0 1 6 10" /><path d="M54 24l-1-5 -4 2" /></>,
  }[view];
  return (
    <svg viewBox="0 0 64 48" className="pratos3d-angle__art" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      {plate}
    </svg>
  );
}

function parseCm(value: string) {
  const cm = Number(value.replace(",", "."));
  return value.trim() !== "" && Number.isFinite(cm) && cm >= DISH3D_SIZE_MIN_CM && cm <= DISH3D_SIZE_MAX_CM ? cm : null;
}

export function GenerateWizard({ product, cost, balance, onClose, onSent }: {
  product: Dish3dProductRow;
  cost: number;
  balance: number;
  onClose: () => void;
  /** Envio aceito: a página recarrega a lista (o prato entra em "Montando o 3D"). */
  onSent: () => Promise<void>;
}) {
  const [step, setStep] = useState(0);
  const [files, setFiles] = useState<File[]>([]);
  const [width, setWidth] = useState(product.widthMm ? String(product.widthMm / 10).replace(".", ",") : "");
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
  const [dragging, setDragging] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const dialog = useRef<HTMLDivElement>(null);
  const cm = parseCm(width);
  const previews = useMemo(() => files.map((f) => URL.createObjectURL(f)), [files]);
  useEffect(() => () => previews.forEach((u) => URL.revokeObjectURL(u)), [previews]);
  useEffect(() => { dialog.current?.focus(); }, [step, sent]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape" && !sending) onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, sending]);

  function add(list: FileList | File[] | null) {
    setError(null);
    const chosen = Array.from(list ?? []);
    if (!chosen.length) return;
    if (chosen.some((f) => !ACCEPT.includes(f.type))) return setError("Use fotos JPG, PNG ou WEBP.");
    if (chosen.some((f) => f.size > DISH3D_MAX_PHOTO_BYTES)) return setError("Cada foto pode ter até 8 MB.");
    const next = [...files, ...chosen];
    if (next.length > DISH3D_MAX_PHOTOS) setError(`Cabem ${DISH3D_MAX_PHOTOS} fotos. Ficamos com as ${DISH3D_MAX_PHOTOS} primeiras.`);
    setFiles(next.slice(0, DISH3D_MAX_PHOTOS));
  }

  async function send() {
    if (!files.length || cm === null) return;
    setSending(true);
    setError(null);
    const result = await dish3dApi.generate(product.id, files, cm);
    setSending(false);
    if (!result.ok) return setError(result.error);
    setSent(true);
    await onSent();
  }

  const canNext = step === 0 ? files.length > 0 : step === 1 ? cm !== null : true;

  return (
    <div className="pratos3d__overlay" role="presentation">
      <div ref={dialog} tabIndex={-1} className="pratos3d__dialog pratos3d-wizard" role="dialog" aria-modal="true" aria-labelledby="pratos3d-wizard-title">
        <div className="pratos3d__dialog-head">
          <div>
            <p className="pratos3d__eyebrow">Criar prato 3D</p>
            <h2 id="pratos3d-wizard-title">{product.name}</h2>
            {product.category ? <span className="pratos3d__muted">{product.category}</span> : null}
          </div>
          <button type="button" className="pratos3d__close" aria-label="Fechar" onClick={onClose} disabled={sending}><Icon name="close" size={18} /></button>
        </div>

        {sent ? (
          <div className="pratos3d-wizard__done" role="status">
            <span className="pratos3d-wizard__done-icon"><Icon name="clock" size={28} /></span>
            <h3>Pronto! Estamos montando o seu prato em 3D.</h3>
            <p>Leva de <strong>2 a 5 minutos</strong>. Pode fechar esta janela e continuar usando o sistema: o prato aparece como <strong>&quot;Montando o 3D&quot;</strong> na lista e avisamos aqui quando ficar pronto.</p>
            <p className="pratos3d__muted">Quando terminar, é só conferir como ficou e tocar em &quot;Publicar no cardápio&quot;.</p>
            <Button variant="primary" onClick={onClose}>Entendi</Button>
          </div>
        ) : (
          <>
            <ol className="pratos3d-steps" aria-label="Etapas">
              {STEPS.map((label, i) => (
                <li key={label} className="pratos3d-steps__item" data-state={i < step ? "done" : i === step ? "current" : "todo"} aria-current={i === step ? "step" : undefined}>
                  <span className="pratos3d-steps__dot">{i < step ? <Icon name="check" size={14} /> : i + 1}</span>
                  {label}
                </li>
              ))}
            </ol>

            {step === 0 ? (
              <section className="pratos3d-wizard__body" aria-label="Passo 1: fotos">
                <p className="pratos3d-wizard__lead">Tire <strong>de 1 a {DISH3D_MAX_PHOTOS} fotos do mesmo prato</strong>, servido. Quanto mais ângulos, melhor o 3D. <strong>Recomendado: {DISH3D_MAX_PHOTOS} fotos.</strong></p>
                <ul className="pratos3d-angles">
                  {ANGLES.map((a, i) => (
                    <li key={a.view} className="pratos3d-angle" data-filled={i < files.length || undefined}>
                      {previews[i] ? <img src={previews[i]} alt={`Foto ${i + 1}`} className="pratos3d-angle__photo" /> : <AngleArt view={a.view} />}
                      <strong>{i + 1}. {a.title}</strong>
                      <span>{a.hint}</span>
                      {previews[i] ? (
                        <button type="button" className="pratos3d-angle__remove" aria-label={`Tirar a foto ${i + 1}`} onClick={() => setFiles((all) => all.filter((_, j) => j !== i))}>
                          <Icon name="close" size={14} />
                        </button>
                      ) : null}
                    </li>
                  ))}
                </ul>
                {files.length < DISH3D_MAX_PHOTOS ? (
                  <div
                    className="pratos3d-drop"
                    data-dragging={dragging || undefined}
                    onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
                    onDragLeave={() => setDragging(false)}
                    onDrop={(e) => { e.preventDefault(); setDragging(false); add(e.dataTransfer.files); }}
                  >
                    <Icon name="image" size={24} />
                    <span>{files.length ? `${files.length} de ${DISH3D_MAX_PHOTOS} fotos. Pode adicionar mais.` : "Arraste as fotos para cá ou"}</span>
                    <Button variant={files.length ? "secondary" : "primary"} icon="plus" onClick={() => input.current?.click()}>{files.length ? "Adicionar foto" : "Escolher fotos"}</Button>
                    <input ref={input} type="file" accept={ACCEPT.join(",")} multiple hidden onChange={(e) => { add(e.target.files); e.target.value = ""; }} aria-label="Fotos do prato" />
                  </div>
                ) : (
                  <p className="pratos3d__ok"><Icon name="check" size={16} /> {DISH3D_MAX_PHOTOS} fotos: ótimo!</p>
                )}
                <div className="pratos3d-dodont">
                  <div>
                    <strong className="pratos3d-dodont__ok"><Icon name="check" size={15} /> Faça</strong>
                    <ul><li>Prato inteiro aparecendo</li><li>Boa luz (perto da janela)</li><li>Fundo liso, mesa limpa</li></ul>
                  </div>
                  <div>
                    <strong className="pratos3d-dodont__no"><Icon name="close" size={15} /> Evite</strong>
                    <ul><li>Mãos ou talheres na foto</li><li>Toalha estampada ou outros pratos no fundo</li><li>Bebida em copo transparente (o 3D costuma sair ruim)</li><li>Foto escura ou tremida</li><li>Pratos diferentes nas fotos</li></ul>
                  </div>
                </div>
              </section>
            ) : null}

            {step === 1 ? (
              <section className="pratos3d-wizard__body" aria-label="Passo 2: tamanho">
                <p className="pratos3d-wizard__lead">Qual a <strong>largura do prato</strong>, já servido? Assim o cliente vê o prato <strong>do tamanho de verdade</strong> em cima da mesa, pela câmera do celular.</p>
                <div className="pratos3d-ruler" aria-hidden="true">
                  <svg viewBox="0 0 200 70" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                    <ellipse cx="100" cy="42" rx="70" ry="20" />
                    <ellipse cx="100" cy="40" rx="42" ry="11" />
                    <path d="M30 10h140M30 4v12M170 4v12" />
                  </svg>
                  <span>Meça com uma régua a <strong>maior medida</strong>, vendo o prato de cima.</span>
                </div>
                <label className="pratos3d__field">
                  Largura do prato
                  <span className="pratos3d__unit">
                    <input inputMode="decimal" value={width} autoFocus onChange={(e) => { setWidth(e.target.value); setError(null); }} placeholder="Ex.: 18" aria-describedby="pratos3d-width-help" />
                    <span>cm</span>
                  </span>
                </label>
                <p id="pratos3d-width-help" className="pratos3d__muted">
                  {width.trim() && cm === null ? <span className="pratos3d__error">Informe de {DISH3D_SIZE_MIN_CM} a {DISH3D_SIZE_MAX_CM} cm.</span> : `Um prato de ramen costuma ter de 18 a 22 cm. Dá para mudar depois.`}
                </p>
              </section>
            ) : null}

            {step === 2 ? (
              <section className="pratos3d-wizard__body" aria-label="Passo 3: confirmar">
                <p className="pratos3d-wizard__lead">Confira antes de enviar:</p>
                <dl className="pratos3d-summary">
                  <div><dt>Fotos</dt><dd>{files.length} {files.length === 1 ? "foto" : "fotos"}{files.length < 3 ? " (mais fotos deixam o 3D melhor)" : ""}</dd></div>
                  <div><dt>Largura do prato</dt><dd>{width.replace(".", ",")} cm</dd></div>
                  <div><dt>Custo</dt><dd><strong>{cost} créditos</strong></dd></div>
                  <div><dt>Saldo depois</dt><dd>{balance - cost} créditos</dd></div>
                </dl>
                <ul className="pratos3d-assure">
                  <li><Icon name="info" size={16} /> Se não der certo, <strong>os créditos voltam</strong> sozinhos.</li>
                  <li><Icon name="eye" size={16} /> O 3D <strong>não vai direto para o cardápio</strong>: você confere antes e publica só se gostar.</li>
                  {product.model3dUrl ? <li><Icon name="alert" size={16} /> Este prato já tem um 3D. O novo substitui o atual quando ficar pronto.</li> : null}
                </ul>
              </section>
            ) : null}

            {error ? <StateMessage tone="danger" title="Atenção">{error}</StateMessage> : null}

            <div className="pratos3d__dialog-actions">
              {step > 0 ? <Button onClick={() => { setError(null); setStep(step - 1); }} disabled={sending}>Voltar</Button> : <Button variant="quiet" onClick={onClose}>Cancelar</Button>}
              {step < 2 ? (
                <Button variant="primary" disabled={!canNext} onClick={() => { setError(null); setStep(step + 1); }}>Continuar</Button>
              ) : (
                <Button variant="primary" busy={sending} onClick={() => void send()}>Gerar 3D por {cost} créditos</Button>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
