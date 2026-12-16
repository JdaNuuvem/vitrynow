// Endereços públicos da reserva e do linktree da mesa (um lugar só; o NFC e o painel usam os mesmos).
export const storeReservationPath = (slug: string) => `/loja/${encodeURIComponent(slug)}/reservar`;
export const tableMenuPath = (slug: string, token: string) => `/loja/${encodeURIComponent(slug)}/m/${encodeURIComponent(token)}`;
/** "12" vira "Mesa 12"; quem já chamou de "Mesa 12" fica como está. */
export const tableDisplayName = (label: string) => (/^mesa\s/iu.test(label) ? label : `Mesa ${label}`);
