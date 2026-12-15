import Link from "next/link";
import type { ReactNode } from "react";
import { VitryBrand } from "@/shared/ui/VitryBrand";
import { ThemeControls } from "@/shared/design/ThemeControls";

export function AuthCard({ title, description, children, backToLogin = false }: {
  title?: string;
  description?: string;
  children: ReactNode;
  backToLogin?: boolean;
}) {
  return (
    <div className="auth__card">
      <header className="auth__brandline">
        <Link href="/" className="auth__brand" aria-label="Vitry, página inicial"><VitryBrand /></Link>
        <ThemeControls compact />
      </header>
      {title && (
        <div className="auth__heading">
          <h1 className="auth__title">{title}</h1>
          {description && <p className="auth__text">{description}</p>}
        </div>
      )}
      {children}
      {backToLogin && (
        <Link href="/login" className="auth__link auth__link--back">
          Voltar ao login
        </Link>
      )}
    </div>
  );
}
