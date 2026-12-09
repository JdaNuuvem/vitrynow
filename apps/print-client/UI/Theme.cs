using System;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Windows.Forms;

namespace MeuCardapio.PrintClient.UI
{
    // Cores e peças visuais do Vitry no app de impressão. FONTE: os tokens do painel web (apps/web, --brand-*, --ink, --line, --ok...).
    // Mudou a marca no painel? Atualize aqui também.
    public static class Theme
    {
        public static readonly Color Plum = ColorTranslator.FromHtml("#371D31");      // --brand-plum (fundo da marca, texto forte)
        public static readonly Color PlumSoft = ColorTranslator.FromHtml("#4A2A42");  // ameixa um tom acima (bordas sobre o ameixa)
        public static readonly Color Guava = ColorTranslator.FromHtml("#EF716A");     // --brand-guava (destaque)
        public static readonly Color Ivory = ColorTranslator.FromHtml("#FFF4DF");     // --brand-ivory (fundo das telas)
        public static readonly Color Surface = Color.White;                          // --surface (cartões)
        public static readonly Color SurfaceSoft = ColorTranslator.FromHtml("#F6F0EA"); // --surface-soft
        public static readonly Color Ink = Plum;                                     // --ink
        public static readonly Color InkSoft = ColorTranslator.FromHtml("#6C5965");   // --ink-soft
        public static readonly Color Line = ColorTranslator.FromHtml("#E4D9D6");      // --line
        public static readonly Color Ok = ColorTranslator.FromHtml("#1F704E");        // --ok
        public static readonly Color OkBg = ColorTranslator.FromHtml("#E5F3E9");      // --ok-bg
        public static readonly Color Warn = ColorTranslator.FromHtml("#864607");      // --warn
        public static readonly Color WarnBg = ColorTranslator.FromHtml("#FFF0DD");    // --warn-bg
        public static readonly Color Danger = ColorTranslator.FromHtml("#AC2336");    // --danger
        public static readonly Color DangerBg = ColorTranslator.FromHtml("#FFF0F1");  // --danger-bg

        public static Font Font(float size, FontStyle style = FontStyle.Regular) => new Font("Segoe UI", size, style);
        public static Font Semibold(float size) => new Font("Segoe UI Semibold", size);

        public static GraphicsPath Rounded(Rectangle r, int radius)
        {
            var p = new GraphicsPath();
            int d = radius * 2;
            p.AddArc(r.X, r.Y, d, d, 180, 90);
            p.AddArc(r.Right - d, r.Y, d, d, 270, 90);
            p.AddArc(r.Right - d, r.Bottom - d, d, d, 0, 90);
            p.AddArc(r.X, r.Bottom - d, d, d, 90, 90);
            p.CloseFigure();
            return p;
        }

        // Sino desenhado (não depende de fonte de emoji: com "🔔" num Label pequeno sobrava só um "∩" cortado).
        public static void DrawBell(Graphics g, RectangleF box, Color color)
        {
            g.SmoothingMode = SmoothingMode.AntiAlias;
            float w = box.Width, h = box.Height, x = box.X, y = box.Y;
            using (var body = new GraphicsPath())
            {
                body.AddArc(x + w * 0.18f, y + h * 0.10f, w * 0.64f, h * 0.62f, 180, 180);
                body.AddLine(x + w * 0.82f, y + h * 0.41f, x + w * 0.90f, y + h * 0.74f);
                body.AddLine(x + w * 0.90f, y + h * 0.74f, x + w * 0.10f, y + h * 0.74f);
                body.AddLine(x + w * 0.10f, y + h * 0.74f, x + w * 0.18f, y + h * 0.41f);
                body.CloseFigure();
                using (var b = new SolidBrush(color)) g.FillPath(b, body);
            }
            using (var b = new SolidBrush(color))
            {
                g.FillEllipse(b, x + w * 0.39f, y + h * 0.76f, w * 0.22f, h * 0.18f); // badalo
                g.FillEllipse(b, x + w * 0.44f, y + h * 0.02f, w * 0.12f, h * 0.12f); // argola
            }
        }

        // Botão chapado nas cores da marca.
        public static Button Button(string text, bool primary)
        {
            var b = new Button
            {
                Text = text, FlatStyle = FlatStyle.Flat, Cursor = Cursors.Hand, Height = 36, AutoSize = false,
                Font = Semibold(10f), BackColor = primary ? Plum : Surface, ForeColor = primary ? Ivory : Plum,
                UseVisualStyleBackColor = false,
            };
            b.FlatAppearance.BorderColor = primary ? Plum : Line;
            b.FlatAppearance.BorderSize = 1;
            b.FlatAppearance.MouseOverBackColor = primary ? PlumSoft : SurfaceSoft;
            b.FlatAppearance.MouseDownBackColor = primary ? PlumSoft : Line;
            return b;
        }

        public static Label Caption(string text) => new Label { Text = text, AutoSize = true, Font = Semibold(9.5f), ForeColor = Ink, BackColor = Color.Transparent };
        public static Label Hint(string text) => new Label { Text = text, AutoSize = true, Font = Font(8.5f), ForeColor = InkSoft, BackColor = Color.Transparent };
    }

    // Cartão branco com borda suave e cantos arredondados (os controles vão por cima).
    public class Card : Panel
    {
        public Card() { DoubleBuffered = true; BackColor = Theme.Ivory; Padding = new Padding(16); }
        protected override void OnPaint(PaintEventArgs e)
        {
            e.Graphics.SmoothingMode = SmoothingMode.AntiAlias;
            var r = new Rectangle(0, 0, Width - 1, Height - 1);
            using (var path = Theme.Rounded(r, 10))
            using (var fill = new SolidBrush(Theme.Surface))
            using (var pen = new Pen(Theme.Line))
            {
                e.Graphics.FillPath(fill, path);
                e.Graphics.DrawPath(pen, path);
            }
        }
        protected override void OnResize(EventArgs e) { base.OnResize(e); Invalidate(); }
    }

    // Etiqueta de status em pílula (Conectado / Conectando / Sem conexão).
    public class StatusPill : Control
    {
        Color _fg = Theme.InkSoft, _bg = Theme.SurfaceSoft;
        public StatusPill() { DoubleBuffered = true; Font = Theme.Semibold(9f); Height = 26; SetStyle(ControlStyles.SupportsTransparentBackColor, true); BackColor = Color.Transparent; }

        public void Set(string text, Color fg, Color bg)
        {
            Text = text; _fg = fg; _bg = bg;
            using (var g = CreateGraphics()) Width = (int)Math.Ceiling(g.MeasureString(text, Font).Width) + 34;
            Invalidate();
        }

        protected override void OnPaint(PaintEventArgs e)
        {
            var g = e.Graphics;
            g.SmoothingMode = SmoothingMode.AntiAlias;
            using (var path = Theme.Rounded(new Rectangle(0, 0, Width - 1, Height - 1), (Height - 1) / 2))
            using (var b = new SolidBrush(_bg)) g.FillPath(b, path);
            using (var dot = new SolidBrush(_fg)) g.FillEllipse(dot, 11, Height / 2 - 4, 8, 8);
            TextRenderer.DrawText(g, Text, Font, new Rectangle(24, 0, Width - 28, Height), _fg, TextFormatFlags.VerticalCenter | TextFormatFlags.Left | TextFormatFlags.NoPadding);
        }
    }
}
