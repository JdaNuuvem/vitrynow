-- Mesa (QR/NFC): telefone opcional para receber promoções e cupons. A data é o registro do consentimento (LGPD);
-- null = o cliente não autorizou. A anonimização apaga o telefone e esta data juntos.
ALTER TABLE "Order" ADD COLUMN "promoOptInAt" TIMESTAMP(3);
