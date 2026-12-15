import Link from "next/link";
import Image from "next/image";
import { Icon } from "@/shared/icons/Icon";
import { VitryBrand } from "@/shared/ui/VitryBrand";
import { ThemeControls } from "@/shared/design/ThemeControls";
import "@/shared/styles/panel-tokens.css";
import "./home.css";
import { storeMenuPath } from "@meucardapio/shared-types";

export function HomePage() {
  const demoEnabled = process.env.NEXT_PUBLIC_LOCAL_RAMENKU === "1" && process.env.NODE_ENV === "development";
  return (
    <main className="home">
      <header className="home__nav"><VitryBrand /><ThemeControls /></header>
      <section className="home__layout" aria-labelledby="home-title">
        <div className="home__intro">
          <p className="home__label"><Icon name="store" size={19} />Painel do restaurante</p>
          <h1 className="home__title" id="home-title">
            <span>Do pedido ao</span>{" "}
            <span>fechamento<span className="home__stop">.</span></span>
          </h1>
          <p className="home__text">Atualize o cardápio, acompanhe os pedidos do salão e do delivery e confira as vendas do dia na Vitry.</p>
          <div className="home__actions">
            <Link href="/login" className="ds-button ds-button--primary">Entrar no painel <Icon name="arrowRight" size={19} /></Link>
            <Link href="/cadastro" className="ds-button ds-button--secondary">Criar minha loja</Link>
          </div>
        </div>
        <div className="home__visual">
          <div className="home__frame">
            <Image className="home__photo" src="/cozinha-vitry.webp" width={1402} height={1122} priority unoptimized alt="" />
          </div>
          {demoEnabled && (
            <Link href={storeMenuPath("ramenku")} className="home__demo">
              <Image src="/local-ramenku/fachada.webp" alt="" width={44} height={44} unoptimized />
              <span>Ver cardápio de demonstração</span>
              <Icon name="arrowUpRight" size={20} />
            </Link>
          )}
        </div>
      </section>
    </main>
  );
}
