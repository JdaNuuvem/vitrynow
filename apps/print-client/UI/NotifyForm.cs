using System;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Windows.Forms;
using MeuCardapio.PrintClient.Services;

namespace MeuCardapio.PrintClient.UI
{
    // Balão flutuante de "novo pedido" nas cores do Vitry. Desenhado à mão (nada de Label sobreposto: antes o rótulo do sino,
    // de tamanho fixo, ficava POR CIMA do texto e cortava o topo das letras). Some sozinho em 6 s ou ao clicar.
    public class NotifyForm : Form
    {
        const int W = 340, H = 86, Radius = 14;
        readonly string _title;
        readonly string _subtitle;
        readonly Color _accent;
        readonly Color _background;

        public NotifyForm(string title = "Novo pedido!", string subtitle = "Já foi para a impressora da cozinha.", bool danger = false)
        {
            _title = title;
            _subtitle = subtitle;
            _accent = danger ? ColorTranslator.FromHtml("#FF6B7A") : Theme.Guava;
            _background = danger ? Theme.Danger : Theme.Plum;
            FormBorderStyle = FormBorderStyle.None;
            StartPosition = FormStartPosition.Manual;
            TopMost = true;
            ShowInTaskbar = false;
            DoubleBuffered = true;
            BackColor = _background;
            ClientSize = new Size(W, H);
            var area = Screen.PrimaryScreen.WorkingArea;
            Location = new Point(area.Right - W - 20, area.Bottom - H - 20); // canto de baixo, perto do relógio, como os avisos do Windows
            Cursor = Cursors.Hand;
            using (var path = Theme.Rounded(new Rectangle(0, 0, W, H), Radius)) Region = new Region(path);
            Click += (s, e) => Close();

            var timer = new Timer { Interval = 6000 };
            timer.Tick += (s, e) => { timer.Stop(); timer.Dispose(); Close(); };
            timer.Start();
        }

        // Não rouba o foco de quem está digitando no caixa. Com ShowWithoutActivation o WinForms IGNORA o TopMost (o balão nascia atrás da
        // janela ativa), então o "sempre no topo" vai direto no estilo da janela: WS_EX_TOPMOST + WS_EX_NOACTIVATE + WS_EX_TOOLWINDOW (fora do Alt+Tab).
        protected override bool ShowWithoutActivation => true;
        protected override CreateParams CreateParams
        {
            get
            {
                var cp = base.CreateParams;
                cp.ExStyle |= 0x00000008 /* WS_EX_TOPMOST */ | 0x08000000 /* WS_EX_NOACTIVATE */ | 0x00000080 /* WS_EX_TOOLWINDOW */;
                return cp;
            }
        }

        protected override void OnPaint(PaintEventArgs e)
        {
            var g = e.Graphics;
            g.SmoothingMode = SmoothingMode.AntiAlias;
            // faixa de destaque goiaba à esquerda
            using (var b = new SolidBrush(_accent)) g.FillRectangle(b, 0, 0, 6, H);
            // logo do Vitry (favicon do site) com contorno goiaba para destacar do fundo ameixa
            var box = new RectangleF(22, (H - 48) / 2f, 48, 48);
            using (var ring = new SolidBrush(_accent)) using (var p = Theme.Rounded(Rectangle.Round(RectangleF.Inflate(box, 2, 2)), 13)) g.FillPath(ring, p);
            VitryMark.Draw(g, box, 11);
            // textos (TextRenderer mede e desenha igual: nada corta)
            using (var title = Theme.Font(12.5f, FontStyle.Bold))
            using (var sub = Theme.Font(9.5f))
            {
                TextRenderer.DrawText(g, _title, title, new Rectangle(84, 18, W - 100, 26), Theme.Ivory, TextFormatFlags.Left | TextFormatFlags.EndEllipsis | TextFormatFlags.NoPadding);
                TextRenderer.DrawText(g, _subtitle, sub, new Rectangle(84, 46, W - 100, 22), ColorTranslator.FromHtml("#E9D9CF"), TextFormatFlags.Left | TextFormatFlags.EndEllipsis | TextFormatFlags.NoPadding);
            }
        }
    }
}
