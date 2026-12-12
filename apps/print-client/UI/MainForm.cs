using System;
using System.Threading;
using System.Collections.Generic;
using System.Linq;
using System.Drawing;
using System.Drawing.Printing;
using System.Threading.Tasks;
using System.Windows.Forms;
using MeuCardapio.PrintClient.Models;
using MeuCardapio.PrintClient.Services;

namespace MeuCardapio.PrintClient.UI
{
    // Status dos listeners, combos de impressora/som/volume, toast e tray.
    public class MainForm : Form
    {
        // Status da conexão: texto completo fica no rótulo de baixo; a pílula do topo resume (Conectado / Conectando / Sem conexão).
        readonly Label _statusLabel = new Label { AutoSize = true, Font = Theme.Font(8.5f), ForeColor = Theme.InkSoft, BackColor = Theme.Ivory };
        readonly StatusPill _pill = new StatusPill { BackColor = Theme.Plum };
        readonly ComboBox _printers = new ComboBox { DropDownStyle = ComboBoxStyle.DropDownList, Width = 380, Font = Theme.Font(10f), FlatStyle = FlatStyle.Flat };
        readonly ComboBox _sounds = new ComboBox { DropDownStyle = ComboBoxStyle.DropDownList, Width = 180, Font = Theme.Font(10f), FlatStyle = FlatStyle.Flat };
        readonly ComboBox _counter = new ComboBox { DropDownStyle = ComboBoxStyle.DropDownList, Width = 380, Font = Theme.Font(10f), FlatStyle = FlatStyle.Flat };
        readonly CheckBox _counterCopy = new CheckBox { Text = "Também imprimir cada pedido novo no balcão", AutoSize = true, Font = Theme.Font(9.5f), ForeColor = Theme.Ink, BackColor = Theme.Surface, MaximumSize = new Size(396, 0) };
        readonly TrackBar _volume = new TrackBar { Minimum = 0, Maximum = 100, TickFrequency = 10, Width = 180, BackColor = Theme.Surface, TickStyle = TickStyle.None };
        readonly Label _toast = new Label { AutoSize = true, ForeColor = Theme.Ok, BackColor = Theme.Ivory, Font = Theme.Font(9f), MaximumSize = new Size(420, 0) };
        readonly NotifyIcon _tray = new NotifyIcon();
        ToolStripMenuItem _installItem;
        volatile bool _manualUpdateCheck;
        // Indicador fixo (PC-06 d / PC-05): não some como o toast. Vazio = sem problema.
        readonly Label _problemLabel = new Label
        {
            AutoSize = false, Visible = false, ForeColor = Theme.Danger, BackColor = Theme.DangerBg,
            Font = Theme.Semibold(9.5f), Size = new Size(428, 64), Padding = new Padding(10, 8, 10, 8), BorderStyle = BorderStyle.None,
        };
        Button _keyButton;
        string _revokedText;
        IList<string> _failedOrders = new List<string>();

        public MainForm()
        {
            Text = Brand.AppTitle;
            try { Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath); } catch { /* sem ícone embutido no EXE atual */ }
            ClientSize = new Size(460, 430);
            FormBorderStyle = FormBorderStyle.FixedSingle;
            MaximizeBox = false;
            StartPosition = FormStartPosition.CenterScreen;
            BackColor = Theme.Ivory;
            Font = Theme.Font(9.5f);

            // Topo ameixa: marca + status
            var header = new Panel { Dock = DockStyle.Top, Height = 72, BackColor = Theme.Plum };
            // Logo = o favicon do site (UI/VitryMark.cs, desenhado do mesmo SVG)
            var mark = new PictureBox { Image = VitryMark.Render(44), Size = new Size(44, 44), Location = new Point(16, 14), BackColor = Theme.Plum };
            var logo = new Label { Text = "vitry", AutoSize = true, Font = Theme.Font(17f, FontStyle.Bold), ForeColor = Theme.Ivory, Location = new Point(66, 10) };
            var sub = new Label { Text = "Impressão de pedidos", AutoSize = true, Font = Theme.Font(9f), ForeColor = Theme.Guava, Location = new Point(70, 42) };
            _pill.Location = new Point(300, 23);
            SetStatus("Conectando...");
            header.Controls.AddRange(new Control[] { mark, logo, sub, _pill });

            // Cartão: impressora
            // Cartão: impressoras (cozinha e balcão). Tudo sai sozinho quando o pedido chega; aqui só se escolhe ONDE.
            var printerCard = new Card { Location = new Point(16, 88), Size = new Size(428, 206) };
            var lc1 = Theme.Caption("Cozinha"); lc1.Location = new Point(16, 14);
            var hc1 = Theme.Hint("pedido novo, 2ª via e aviso de cancelamento"); hc1.Location = new Point(84, 16);
            _printers.Location = new Point(16, 38);
            _printers.Width = 396;
            var lc3 = Theme.Caption("Balcão"); lc3.Location = new Point(16, 78);
            var hc3 = Theme.Hint("comprovante do cliente"); hc3.Location = new Point(76, 80);
            _counter.Location = new Point(16, 102);
            _counter.Width = 396;
            _counterCopy.Location = new Point(16, 140);
            var hp = Theme.Hint("O comprovante do cliente se liga no painel, em Impressoras."); hp.Location = new Point(16, 176); hp.MaximumSize = new Size(396, 0);
            printerCard.Controls.AddRange(new Control[] { lc1, hc1, _printers, lc3, hc3, _counter, _counterCopy, hp });

            // Cartão: alerta de pedido novo
            var soundCard = new Card { Location = new Point(16, 306), Size = new Size(428, 112) };
            var lc2 = Theme.Caption("Som do alerta"); lc2.Location = new Point(16, 14);
            _sounds.Location = new Point(16, 40);
            var lv = Theme.Caption("Volume"); lv.Location = new Point(220, 14);
            _volume.Location = new Point(212, 38);
            _volume.Value = Math.Max(_volume.Minimum, Math.Min(_volume.Maximum, AppSettings.Current.SoundVolume));
            var test = Theme.Button("Testar alerta", false); test.Location = new Point(16, 70); test.Width = 140; test.Height = 32;
            test.Click += (s, e) => ShowAlert("Teste de alerta", "É assim que um pedido novo aparece.");
            soundCard.Controls.AddRange(new Control[] { lc2, _sounds, lv, _volume, test });

            _problemLabel.Location = new Point(16, 314);
            _keyButton = Theme.Button("Configurar chave", false); var key = _keyButton; key.Width = 160;
            key.Click += (s, e) => OpenSetup();
            _statusLabel.MaximumSize = new Size(254, 0);

            _statusLabel.Visible = false; // o detalhe já aparece na linha de aviso (_toast); a pílula resume
            Controls.AddRange(new Control[] { header, printerCard, soundCard, _problemLabel, key, _statusLabel, _toast });
            Relayout();

            ReloadPrinters();
            ReloadCounter();
            _sounds.Items.AddRange(new object[] { "Sino", "Padrão", "Som personalizado..." });
            _sounds.SelectedIndex = Math.Max(0, AppSettings.Current.DropdownIndex - 1);

            _printers.SelectedIndexChanged += OnPrinterChanged;
            _counter.SelectedIndexChanged += OnCounterChanged;
            _counterCopy.CheckedChanged += (s, e) => { AppSettings.Current.CounterCopyOfOrders = _counterCopy.Checked; AppSettings.Save(); };
            _sounds.SelectedIndexChanged += OnSoundChanged;
            _volume.Scroll += OnVolumeChanged;

            WireAppEvents();

            _tray.Icon = Icon ?? SystemIcons.Application;
            _tray.Visible = true; // sempre na bandeja: é por ele que se abre a janela (duplo clique)
            var menu = new ContextMenuStrip();
            menu.Items.Add("Abrir", null, (s, e) => RestoreFromTray());
            menu.Items.Add("Configurar chave...", null, (s, e) => OpenSetup());
            menu.Items.Add("Verificar atualizações", null, (s, e) => { _manualUpdateCheck = true; Task.Run(() => Updater.CheckForUpdate()); });
            _installItem = new ToolStripMenuItem("Instalar atualização...", null, (s, e) => PromptInstallUpdate()) { Visible = false };
            menu.Items.Add(_installItem);
            menu.Items.Add("Sair", null, (s, e) => { _exiting = true; Close(); });
            _tray.ContextMenuStrip = menu;
            // Duplo clique (ou clique no balão) no ícone da bandeja abre a janela.
            _tray.MouseDoubleClick += (s, e) => { if (e.Button == MouseButtons.Left) RestoreFromTray(); };
            _tray.BalloonTipClicked += (s, e) => RestoreFromTray();

            Updater.StatusChanged += text => BeginInvoke(new Action(() => Toast(text)));
            Updater.UpdateReady += r => BeginInvoke(new Action(() => OnUpdateReady(r)));
            Updater.PendingLost += () => BeginInvoke(new Action(() => _installItem.Visible = false));

            if (App.AutoStart) WindowState = FormWindowState.Minimized;

            // Atalho aberto de novo com o app já rodando: a segunda cópia manda este sinal e a janela aparece.
            _showSignal = SingleInstance.CreateShowSignal();
            ThreadPool.RegisterWaitForSingleObject(_showSignal, (state, timedOut) =>
            {
                if (IsHandleCreated && !IsDisposed) BeginInvoke(new Action(RestoreFromTray));
            }, null, -1, false);

            Shown += (s, e) =>
            {
                WarnAboutTokenMigration();
                App.StartListeners();
                if (Updater.IsConfigured) Task.Run(() => Updater.CheckForUpdate());
            };
        }

        // PC-13: a atualização NUNCA instala sozinha. Verificada e baixada, ela espera o "sim" do lojista, porque o
        // instalador fecha o app e pode interromper a impressão no horário de pico.
        void OnUpdateReady(UpdateResult r)
        {
            _installItem.Text = "Instalar atualização " + r.Version + "...";
            _installItem.Visible = true;
            bool manual = _manualUpdateCheck; _manualUpdateCheck = false;
            if (manual) { PromptInstallUpdate(); return; }
            // Verificação automática: só avisa (balão + item no menu), sem tirar o foco da cozinha.
            if (_tray.Visible)
                _tray.ShowBalloonTip(10000, Brand.AppTitle,
                    (r.Required ? "Atualização obrigatória " : "Atualização ") + r.Version + " pronta. Clique com o botão direito no ícone > Instalar atualização, num momento tranquilo.",
                    r.Required ? ToolTipIcon.Warning : ToolTipIcon.Info);
        }

        void PromptInstallUpdate()
        {
            var r = Updater.Pending;
            if (r == null) { Toast(Updater.PendingLostMessage); _installItem.Visible = false; return; }
            var text = "Instalar a atualização " + r.Version + " agora?" + Environment.NewLine
                + "Arquivo conferido (assinatura e SHA-256 " + r.ExpectedSha256.Substring(0, Math.Min(16, r.ExpectedSha256.Length)) + "...)." + Environment.NewLine + Environment.NewLine
                + "O aplicativo será fechado e a impressão para até você abri-lo de novo (os pedidos novos ficam na fila e saem depois)."
                + Environment.NewLine + "Prefira um momento sem pedidos."
                + (r.Required ? Environment.NewLine + Environment.NewLine + "Esta versão do aplicativo não é mais suportada: atualize assim que puder." : "");
            if (MessageBox.Show(this, text, Brand.AppTitle, MessageBoxButtons.YesNo, r.Required ? MessageBoxIcon.Warning : MessageBoxIcon.Question) != DialogResult.Yes)
            {
                Updater.DiscardPending(); // não deixa o instalador esperando em disco; "Verificar atualizações" baixa de novo quando quiser
                _installItem.Visible = false;
                Toast("Atualização adiada. Use o menu do ícone > Verificar atualizações quando quiser.");
                return;
            }
            bool started = Updater.InstallPending(path => System.Diagnostics.Process.Start(path), msg => Toast(msg));
            if (started)
            {
                _installItem.Visible = false;
                Logger.Info("Atualização " + r.Version + " iniciada pelo lojista");
                Application.Exit();
            }
        }

        // Parecer Nightingale (C2): a migração da chave em texto puro precisa ser visível.
        void WarnAboutTokenMigration()
        {
            switch (AppSettings.Current.Migration)
            {
                case TokenMigration.SaveFailed:
                    Logger.Error("Chave de impressora ainda em texto puro em settings.json: não foi possível regravar");
                    SetStatus("ATENÇÃO: a chave de impressora ainda não está protegida neste computador.");
                    MessageBox.Show(this,
                        "Não foi possível proteger a chave de impressora neste computador (o arquivo de configuração não pôde ser gravado)." + Environment.NewLine + Environment.NewLine
                        + "Verifique as permissões da pasta " + AppSettings.BaseDirectory + ". O aplicativo tentará de novo na próxima abertura.",
                        Brand.AppTitle, MessageBoxButtons.OK, MessageBoxIcon.Warning);
                    break;
                case TokenMigration.Protected:
                    Logger.Info("Chave de impressora migrada de texto puro para proteção do Windows");
                    MessageBox.Show(this,
                        "A chave de impressora agora fica protegida neste computador." + Environment.NewLine + Environment.NewLine
                        + "Como a chave anterior estava salva em texto puro, gere uma nova chave no painel (Impressoras) e troque-a pelo menu da bandeja (\"Configurar chave...\").",
                        Brand.AppTitle, MessageBoxButtons.OK, MessageBoxIcon.Information);
                    break;
            }
        }

        void OpenSetup()
        {
            using (var setup = new SetupForm())
            {
                if (setup.ShowDialog(this) == DialogResult.OK)
                {
                    App.Device.RetryNow(); // chave nova vale na hora (se estava pausada, testa já)
                    MessageBox.Show(this, "Configuração salva. A nova chave já está em uso. Se você mudou a URL da API, feche e abra o aplicativo.",
                        Brand.AppTitle, MessageBoxButtons.OK, MessageBoxIcon.Information);
                }
            }
        }

        void WireAppEvents()
        {
            App.Device.StatusChanged += text =>
            {
                Logger.Info(text);
                BeginInvoke(new Action(() => { SetStatus(text); Toast(text); }));
            };
            App.Device.OrderPending += () => BeginInvoke(new Action(OnOrderPending));
            App.Device.OrderCanceled += code => BeginInvoke(new Action(() => OnOrderCanceled(code)));
            App.Device.PrintProblemsChanged += list => BeginInvoke(new Action(() => ShowPrintProblems(list)));
            App.Device.KeyRevoked += () => BeginInvoke(new Action(ShowKeyRevoked));
            App.Device.KeyRestored += () => BeginInvoke(new Action(() => { _revokedText = null; RefreshProblemLabel(); }));
            App.Coordinator.Message += msg => BeginInvoke(new Action(() => { Toast(msg); Logger.Info(msg); }));
            // Fora da thread da interface (PC-15): consultar o Windows sobre a impressora e imprimir podem demorar
            // e não podem travar a janela. As mensagens voltam para a tela pelo BeginInvoke do Coordinator.Message.
            App.Device.TicketReady += order => Task.Run(() => PrintAndAck(order));
        }

        // Indicador persistente de pedidos sem imprimir. O balão do ícone só aparece quando a lista
        // CRESCE (pedido novo com problema), nunca a cada tentativa.
        void ShowPrintProblems(IList<string> list)
        {
            bool grew = list.Any(x => !_failedOrders.Contains(x));
            _failedOrders = list;
            RefreshProblemLabel();
            if (grew && _tray.Visible)
                _tray.ShowBalloonTip(8000, Brand.AppTitle, list.Count + " pedido(s) sem imprimir: " + string.Join(", ", list) + ". Confira papel, cabo e se a impressora está ligada.", ToolTipIcon.Warning);
            _tray.Text = list.Count == 0 ? Brand.AppTitle : Brand.Product + ": " + list.Count + " pedido(s) SEM IMPRIMIR";
        }

        void ShowKeyRevoked()
        {
            _pill.Set("Chave recusada", Theme.Danger, Theme.DangerBg);
            _pill.Left = ClientSize.Width - _pill.Width - 18;
            _revokedText = "CHAVE DE IMPRESSORA RECUSADA. A impressão está PAUSADA. Gere uma chave nova no painel e use \"Configurar chave...\" na bandeja. O app volta sozinho quando a chave valer.";
            RefreshProblemLabel();
            if (_tray.Visible) _tray.ShowBalloonTip(10000, Brand.AppTitle, "Chave de impressora revogada: impressão pausada.", ToolTipIcon.Error);
        }

        void RefreshProblemLabel()
        {
            if (_revokedText != null) { _problemLabel.Text = _revokedText; _problemLabel.Visible = true; Relayout(); return; }
            _problemLabel.Visible = _failedOrders.Count > 0;
            if (_failedOrders.Count > 0)
                _problemLabel.Text = _failedOrders.Count + " pedido(s) SEM IMPRIMIR: " + string.Join(", ", _failedOrders.Take(6)) + (_failedOrders.Count > 6 ? "…" : "")
                    + Environment.NewLine + "Confira papel, cabo e se a impressora está ligada.";
            Relayout();
        }

        // O aviso de problema entra entre os cartões e os botões e empurra o resto (nunca fica por cima de nada).
        void Relayout()
        {
            int y = 428;
            if (_problemLabel.Visible) { _problemLabel.Location = new Point(16, y); y += _problemLabel.Height + 10; }
            _keyButton.Location = new Point(16, y);
            _statusLabel.Location = new Point(190, y + 9);
            _toast.Location = new Point(190, y + 10);
            _toast.MaximumSize = new Size(254, 0);
            ClientSize = new Size(460, y + Math.Max(36, _toast.Height + 10) + 18);
        }

        void OnOrderPending()
        {
            if (!AppSettings.Current.ReceiveAlerts) { Logger.Info("Pedido novo: alerta desligado nas configurações"); return; }
            Logger.Info("Pedido novo: alerta exibido");
            ShowAlert("Novo pedido!", "Já foi para a impressora da cozinha.");
        }

        // Cancelamento: alerta vermelho e mais longo (a cozinha pode já estar preparando). Toca o som mesmo com o papel saindo.
        void OnOrderCanceled(string code)
        {
            if (!AppSettings.Current.ReceiveAlerts) { Logger.Info("Pedido #" + code + " cancelado: alerta desligado nas configurações"); return; }
            Logger.Info("Pedido #" + code + " cancelado: alerta exibido");
            ShowAlert("Pedido #" + code + " CANCELADO", "Não preparar. Não entregar.", true);
        }

        void ShowAlert(string title, string subtitle, bool danger = false)
        {
            // O balão fica vivo até o timer dele fechar (antes era descartado na mesma linha em que aparecia: R12).
            var n = new NotifyForm(title, subtitle, danger);
            n.FormClosed += (s2, e2) => n.Dispose();
            n.Show();
            App.Audio.Play(AppSettings.Current.DropdownIndex, AppSettings.Current.CustomSound, AppSettings.Current.SoundVolume);
        }

        // Pílula do topo: só muda com mensagem de CONEXÃO (as outras, como "Modo de impressão...", não dizem nada sobre estar conectado).
        void SetStatus(string text)
        {
            _statusLabel.Text = text;
            var t = (text ?? "").ToLowerInvariant();
            if (t.Contains("revogad") || t.Contains("chave de impressora recusada") || t.StartsWith("configuração recusada"))
                _pill.Set("Chave recusada", Theme.Danger, Theme.DangerBg);
            else if (t.StartsWith("erro (") || t.Contains("sem conex"))
                _pill.Set("Sem conexão", Theme.Danger, Theme.DangerBg);
            else if (t.Contains("usando polling"))
                _pill.Set("Conectado (lento)", Theme.Warn, Theme.WarnBg);
            else if (t.Contains("conectado em tempo real") || t.Contains("voltou a ser aceita"))
                _pill.Set("Conectado", Theme.Ok, Theme.OkBg);
            else if (t.StartsWith("conectando"))
                _pill.Set("Conectando", Theme.Warn, Theme.WarnBg);
            else return;
            _pill.Left = ClientSize.Width - _pill.Width - 18;
        }

        void PrintAndAck(PrintableOrder order)
        {
            // Tudo (montar, imprimir, gravar no ledger, avisar a API) está em PrintCoordinator, testado sem tela.
            App.Coordinator.Handle(order);
        }

        void ReloadPrinters()
        {
            var prev = AppSettings.Current.SelectedPrinter;
            _printers.Items.Clear();
            var names = MeuCardapio.PrintClient.Printing.GdiPrintTarget.InstalledNames();
            // Impressora virtual ligada (VirtualPrinterFolder): os tíquetes vão para a pasta, não para o Windows. Diz isso na tela.
            if (!string.IsNullOrWhiteSpace(AppSettings.Current.VirtualPrinterFolder))
            {
                _printers.Items.Add("Impressora virtual (pasta " + System.IO.Path.GetFileName(AppSettings.Current.VirtualPrinterFolder.TrimEnd('\\', '/')) + ")");
                _printers.SelectedIndex = 0;
                _printers.Enabled = false;
                return;
            }
            if (names.Length == 0)
            {
                _printers.Items.Add("Nenhuma impressora encontrada no Windows");
                _printers.SelectedIndex = 0;
                _printers.Enabled = false;
                if (MeuCardapio.PrintClient.Printing.GdiPrintTarget.SpoolerUnavailable)
                    Toast("O serviço de impressão do Windows está parado. Reinicie o computador ou ligue o serviço \"Spooler de Impressão\".");
                return;
            }
            _printers.Enabled = true;
            _printers.Items.AddRange(names);
            if (MeuCardapio.PrintClient.Printing.GdiPrintTarget.SpoolerUnavailable)
                Toast("O serviço de impressão do Windows está parado. Reinicie o computador ou ligue o serviço \"Spooler de Impressão\".");
            int idx = !string.IsNullOrEmpty(prev) ? Array.IndexOf(names, prev) : -1;
            _printers.SelectedIndex = idx >= 0 ? idx : (names.Length > 0 ? 0 : -1);
        }

        void OnPrinterChanged(object sender, EventArgs e)
        {
            AppSettings.Current.DropdownPrintIndex = _printers.SelectedIndex;
            AppSettings.Current.SelectedPrinter = _printers.SelectedItem as string ?? "";
            AppSettings.Save();
            App.Printer.SelectPrinter(_printers.SelectedIndex);
            App.ConfigureCounter(); // se o balcão era igual à nova da cozinha, deixa de ser separado
            Toast("Cozinha: " + AppSettings.Current.SelectedPrinter);
        }

        // Balcão: 1º item = mesma da cozinha (sem impressora separada). No modo virtual, a opção é a subpasta "Balcao".
        void ReloadCounter()
        {
            _counter.Items.Clear();
            _counter.Items.Add("Mesma da cozinha");
            string[] names = App.IsVirtual ? new[] { App.VirtualCounter } : MeuCardapio.PrintClient.Printing.GdiPrintTarget.InstalledNames();
            _counter.Items.AddRange(names);
            var saved = AppSettings.Current.CounterPrinter ?? "";
            int idx = saved.Length == 0 ? -1 : Array.FindIndex(names, n => string.Equals(n, saved, StringComparison.OrdinalIgnoreCase));
            _counter.SelectedIndex = idx >= 0 ? idx + 1 : 0;
            _counter.Enabled = names.Length > 0;
            _counterCopy.Checked = AppSettings.Current.CounterCopyOfOrders;
            _counterCopy.Enabled = _counter.SelectedIndex > 0;
        }

        void OnCounterChanged(object sender, EventArgs e)
        {
            AppSettings.Current.CounterPrinter = _counter.SelectedIndex <= 0 ? "" : (_counter.SelectedItem as string ?? "");
            AppSettings.Save();
            App.ConfigureCounter();
            _counterCopy.Enabled = _counter.SelectedIndex > 0;
            Toast(_counter.SelectedIndex <= 0 ? "Balcão: usa a impressora da cozinha." : "Balcão: " + AppSettings.Current.CounterPrinter);
        }

        void OnSoundChanged(object sender, EventArgs e)
        {
            AppSettings.Current.DropdownIndex = _sounds.SelectedIndex + 1;
            if (_sounds.SelectedIndex == 2)
            {
                using (var ofd = new OpenFileDialog { Title = "Som personalizado", Filter = "Áudio WAV|*.wav" })
                {
                    if (ofd.ShowDialog(this) == DialogResult.OK)
                        AppSettings.Current.CustomSound = ofd.FileName;
                }
            }
            AppSettings.Save();
            App.Audio.Play(AppSettings.Current.DropdownIndex, AppSettings.Current.CustomSound, _volume.Value);
        }

        void OnVolumeChanged(object sender, EventArgs e)
        {
            AppSettings.Current.SoundVolume = _volume.Value;
            AppSettings.Save();
        }

        void Toast(string msg) { _toast.Text = msg; Relayout(); }

        bool _exiting;
        EventWaitHandle _showSignal;

        /// <summary>Traz a janela de volta da bandeja: mostra, tira do minimizado e põe na frente.</summary>
        void RestoreFromTray()
        {
            Show();
            ShowInTaskbar = true;
            if (WindowState == FormWindowState.Minimized) WindowState = FormWindowState.Normal;
            if (IsIconic(Handle)) ShowWindow(Handle, SW_RESTORE); // minimizada pelo Windows sem o WinForms saber
            Activate();
            BringToFront();
            SetForegroundWindow(Handle);
        }

        const int SW_RESTORE = 9;
        [System.Runtime.InteropServices.DllImport("user32.dll")] static extern bool IsIconic(IntPtr hWnd);
        [System.Runtime.InteropServices.DllImport("user32.dll")] static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);
        [System.Runtime.InteropServices.DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr hWnd);

        protected override void OnFormClosing(FormClosingEventArgs e)
        {
            // Fechar no X só esconde (o app segue imprimindo e o ícone da bandeja abre de novo); "Sair" encerra.
            if (!_exiting && e.CloseReason == CloseReason.UserClosing)
            {
                e.Cancel = true;
                Hide();
                _tray.Visible = true;
                return;
            }
            App.Shutdown();
            _tray.Visible = false;
            base.OnFormClosing(e);
        }
    }
}
