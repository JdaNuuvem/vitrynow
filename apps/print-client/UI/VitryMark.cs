using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Globalization;

namespace MeuCardapio.PrintClient.UI
{
    // O símbolo do Vitry (o "v" do favicon do site: apps/web/public/vitry-mark.svg), desenhado com GDI+.
    // Os caminhos abaixo são COPIADOS do SVG (viewBox interno 233 181 498 374, posicionado em 204,259 672x534 num quadrado de 1080).
    // Mudou o favicon? Copie os "d" de novo e rode generate-icon.ps1 (ele usa este mesmo arquivo para gerar Resources\icon.ico).
    public static class VitryMark
    {
        static readonly KeyValuePair<Color, string>[] Paths =
        {
            new KeyValuePair<Color, string>(ColorTranslator.FromHtml("#FFF4DF"), "M443.50,549.51 C420.80,544.50 400.15,531.22 387.48,513.50 C385.12,510.20 375.32,491.52 365.71,472.00 C356.10,452.48 336.04,411.77 321.15,381.55 C306.25,351.33 294.20,326.47 294.35,326.31 C294.51,326.15 299.11,327.86 304.57,330.09 C361.03,353.23 427.57,350.29 478.50,322.40 C511.66,304.25 532.81,282.08 591.92,203.54 C606.59,184.06 602.90,185.00 664.97,185.00 C719.69,185.00 719.47,184.97 724.74,192.90 C729.33,199.80 728.37,203.00 715.65,223.35 C709.41,233.33 698.34,251.18 691.05,263.00 C683.76,274.82 675.42,288.32 672.51,293.00 C669.60,297.68 661.61,310.73 654.76,322.00 C647.90,333.27 634.06,356.00 624.00,372.50 C613.94,389.00 598.19,414.88 589.00,430.00 C579.80,445.12 567.88,464.70 562.49,473.50 C557.10,482.30 549.62,494.60 545.87,500.84 C529.55,527.98 511.90,542.19 486.62,548.52 C475.19,551.39 454.16,551.87 443.50,549.51 Z"),
            new KeyValuePair<Color, string>(ColorTranslator.FromHtml("#EF716A"), "M359.61,312.51 C329.41,308.21 304.84,299.17 282.21,284.03 L273.00,277.87 255.00,241.28 C244.77,220.48 237.00,203.49 237.00,201.91 C237.00,195.51 240.89,189.94 247.50,186.89 C251.23,185.17 255.14,185.04 306.00,185.03 L360.50,185.02 365.50,187.38 C371.92,190.40 373.16,191.87 382.55,207.50 C418.88,267.96 432.91,284.80 457.49,297.39 L464.05,300.75 457.08,303.33 C432.74,312.36 388.08,316.56 359.61,312.51 Z"),
        };
        static readonly Color Background = ColorTranslator.FromHtml("#371D31");

        // Desenha o avatar inteiro (fundo ameixa + símbolo) no quadrado `box`. radius > 0 arredonda os cantos do fundo.
        public static void Draw(Graphics g, RectangleF box, float radius = 0, bool background = true)
        {
            var oldMode = g.SmoothingMode;
            g.SmoothingMode = SmoothingMode.AntiAlias;
            g.PixelOffsetMode = PixelOffsetMode.HighQuality;
            if (background)
            {
                using (var b = new SolidBrush(Background))
                {
                    if (radius <= 0) g.FillRectangle(b, box);
                    else using (var p = Rounded(box, radius)) g.FillPath(b, p);
                }
            }
            float k = box.Width / 1080f;
            // viewBox interno 498x374 cabe em 672x534 mantendo proporção (meet): escala 672/498 = 1.3494 (largura manda), centralizado na altura.
            float inner = Math.Min(672f / 498f, 534f / 374f);
            float ox = 204f + (672f - 498f * inner) / 2f, oy = 259f + (534f - 374f * inner) / 2f;
            foreach (var p in Paths)
            {
                using (var path = Parse(p.Value))
                using (var m = new Matrix())
                using (var b = new SolidBrush(p.Key))
                {
                    m.Translate(box.X, box.Y);
                    m.Scale(k, k);
                    m.Translate(ox, oy);
                    m.Scale(inner, inner);
                    m.Translate(-233f, -181f);
                    path.Transform(m);
                    g.FillPath(b, path);
                }
            }
            g.SmoothingMode = oldMode;
        }

        public static Bitmap Render(int size, float radiusFraction = 0.22f)
        {
            var bmp = new Bitmap(size, size, System.Drawing.Imaging.PixelFormat.Format32bppArgb);
            using (var g = Graphics.FromImage(bmp))
            {
                g.Clear(Color.Transparent);
                Draw(g, new RectangleF(0, 0, size, size), size * radiusFraction);
            }
            return bmp;
        }

        static GraphicsPath Rounded(RectangleF r, float radius)
        {
            var p = new GraphicsPath();
            float d = radius * 2;
            p.AddArc(r.X, r.Y, d, d, 180, 90);
            p.AddArc(r.Right - d, r.Y, d, d, 270, 90);
            p.AddArc(r.Right - d, r.Bottom - d, d, d, 0, 90);
            p.AddArc(r.X, r.Bottom - d, d, d, 90, 90);
            p.CloseFigure();
            return p;
        }

        // Interpreta o subconjunto usado no símbolo: M, L, C (absolutos, com repetição implícita) e Z.
        static GraphicsPath Parse(string d)
        {
            var path = new GraphicsPath(FillMode.Winding);
            var tokens = new List<string>();
            foreach (System.Text.RegularExpressions.Match t in System.Text.RegularExpressions.Regex.Matches(d, @"[MLCZmlcz]|-?\d*\.?\d+(?:e-?\d+)?"))
                tokens.Add(t.Value);
            int i = 0; char cmd = 'M';
            PointF cur = PointF.Empty, start = PointF.Empty;
            Func<float> num = () => float.Parse(tokens[i++], CultureInfo.InvariantCulture);
            while (i < tokens.Count)
            {
                if (char.IsLetter(tokens[i][0])) cmd = char.ToUpperInvariant(tokens[i++][0]);
                switch (cmd)
                {
                    case 'M':
                        cur = start = new PointF(num(), num());
                        path.StartFigure();
                        cmd = 'L'; // pares seguintes ao M são linhas
                        break;
                    case 'L':
                        { var p = new PointF(num(), num()); path.AddLine(cur, p); cur = p; }
                        break;
                    case 'C':
                        { var c1 = new PointF(num(), num()); var c2 = new PointF(num(), num()); var p = new PointF(num(), num()); path.AddBezier(cur, c1, c2, p); cur = p; }
                        break;
                    case 'Z':
                        path.CloseFigure(); cur = start;
                        if (i < tokens.Count && !char.IsLetter(tokens[i][0])) i++; // nada depois do Z além de comando
                        break;
                    default: i++; break;
                }
            }
            return path;
        }
    }
}
