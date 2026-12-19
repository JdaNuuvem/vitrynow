using System;
using System.Diagnostics;
using System.Drawing;
using System.Net.Http;
using System.Threading.Tasks;
using System.Windows.Forms;
using MeuCardapio.PrintClient.Services;

namespace MeuCardapio.PrintClient.UI
{
    // Conectar este computador à loja. Dois caminhos, sem endereço de servidor (o VitryServer decide):
    //  1) "Entrar com a Vitry": abre o navegador, o dono autoriza e a chave vem direto para cá (BrowserLogin);
    //  2) colar a "chave de impressora" gerada no painel (dono em outro lugar, navegador bloqueado).
    public class SetupForm : Form
    {
        const string LoginText = "Entrar com a Vitry";
        static readonly TimeSpan LoginTimeout = TimeSpan.FromMinutes(10);

        readonly Button _login = Theme.Button(LoginText, true);
        readonly Label _loginHint = Theme.Hint("");
        readonly LinkLabel _copyLink = Link("Copiar link para outro navegador");
        readonly LinkLabel _cancelLink = Link("Cancelar");
        // Máscara: a chave nunca aparece na tela (nem a digitada, nem a já salva).
        readonly TextBox _token = new TextBox { Width = 268, UseSystemPasswordChar = true, Font = Theme.Font(10.5f), BorderStyle = BorderStyle.FixedSingle, AccessibleName = "Chave de impressora" };
        readonly Button _useKey = Theme.Button("Conectar", false);
        readonly LinkLabel _panelLink = Link("Gerar a chave no painel");
        readonly Label _status = new Label { AutoSize = true, ForeColor = Theme.Danger, BackColor = Theme.Surface, Font = Theme.Font(9f), MaximumSize = new Size(380, 0) };
        BrowserLogin _pending;

        // Nome da loja quando a conexão veio pelo navegador; vazio pela chave colada.
        public string StoreName { get; private set; }

        public SetupForm()
        {
            StoreName = "";
            Text = Brand.SetupTitle;
            ClientSize = new Size(444, 400);
            FormBorderStyle = FormBorderStyle.FixedSingle;
            MaximizeBox = false;
            StartPosition = FormStartPosition.CenterScreen;
            BackColor = Theme.Ivory;
            Font = Theme.Font(9.5f);

            var header = new Panel { Dock = DockStyle.Top, Height = 72, BackColor = Theme.Plum };
            var logo = new Label { Text = "vitry", AutoSize = true, Font = Theme.Font(20f, FontStyle.Bold), ForeColor = Theme.Guava, Location = new Point(18, 8) };
            var sub = new Label { Text = "Conectar este computador à sua loja", AutoSize = true, Font = Theme.Font(9f), ForeColor = Theme.Ivory, Location = new Point(22, 46) };
            header.Controls.AddRange(new Control[] { logo, sub });

            var card = new Card { Location = new Point(16, 88), Size = new Size(412, 296) };
            _login.SetBounds(16, 18, 380, 46);
            _login.Font = Theme.Semibold(11.5f);
            _login.Click += OnLoginClick;
            _loginHint.Location = new Point(16, 72);
            _copyLink.Location = new Point(14, 94);
            _cancelLink.Location = new Point(334, 94);
            _copyLink.Click += (s, e) => CopyLink();
            _cancelLink.Click += (s, e) => { StopLogin(); ShowStatus("", false); };

            var line = new Panel { BackColor = Theme.Line, Bounds = new Rectangle(16, 126, 380, 1) };
            var caption = Theme.Caption("Ou cole a chave gerada no painel"); caption.Location = new Point(16, 140);
            _token.Location = new Point(16, 167);
            _useKey.SetBounds(296, 164, 100, 32);
            _useKey.Click += OnUseKeyClick;
            _panelLink.Location = new Point(14, 202);
            _panelLink.Click += (s, e) => { if (!OpenBrowser(VitryServer.Web + "/dashboard/impressoras")) ShowStatus("Não consegui abrir o navegador. Entre no painel da Vitry e abra Impressoras.", true); };
            _status.Location = new Point(16, 234);

            card.Controls.AddRange(new Control[] { _login, _loginHint, _copyLink, _cancelLink, line, caption, _token, _useKey, _panelLink, _status });
            Controls.AddRange(new Control[] { header, card });

            // Enter faz o que a pessoa está fazendo: na caixa da chave conecta com ela; fora dela, entra pelo navegador.
            AcceptButton = _login;
            _token.Enter += (s, e) => AcceptButton = _useKey;
            _token.Leave += (s, e) => AcceptButton = _login;
            ActiveControl = _login;
            SetWaiting(false);
            FormClosed += (s, e) => StopLogin();
        }

        static LinkLabel Link(string text)
        {
            return new LinkLabel { Text = text, AutoSize = true, Font = Theme.Font(9f), LinkColor = Theme.Plum, ActiveLinkColor = Theme.Guava, BackColor = Theme.Surface };
        }

        async void OnLoginClick(object sender, EventArgs e)
        {
            if (_pending != null) { OpenPending(); return; } // fechou a aba sem querer: abre a mesma autorização de novo
            BrowserLogin login;
            try { login = new BrowserLogin(VitryServer.Api, VitryServer.Web, Environment.MachineName); }
            catch (Exception ex)
            {
                Logger.Error("Login pelo navegador: não abriu a porta local", ex);
                ShowStatus("Este computador bloqueou o login pelo navegador. Use a chave gerada no painel.", true);
                return;
            }
            _pending = login;
            SetWaiting(true);
            OpenPending();

            BrowserLoginResult result;
            try
            {
                if (await Task.WhenAny(login.Completion, Task.Delay(LoginTimeout)) != login.Completion)
                {
                    if (_pending == login) { StopLogin(); ShowStatus("O tempo para autorizar acabou. Clique em \"" + LoginText + "\" de novo.", true); }
                    return;
                }
                result = await login.Completion;
            }
            catch (OperationCanceledException) { return; } // cancelado ou janela fechada
            if (_pending != login || IsDisposed) return;
            StopLogin();
            BringBack();
            if (!result.Ok) { ShowStatus(result.Error, true); return; }
            StoreName = result.StoreName ?? "";
            SaveAndClose(result.Token);
        }

        void OpenPending()
        {
            if (OpenBrowser(_pending.Url)) ShowStatus("", false);
            else ShowStatus("Não consegui abrir o navegador. Clique em \"Copiar link para outro navegador\" e cole no navegador.", true);
        }

        async void OnUseKeyClick(object sender, EventArgs e)
        {
            var token = _token.Text.Trim();
            if (token.Length == 0) { ShowStatus("Cole a chave gerada no painel, em Impressoras.", true); return; }
            StopLogin();
            ShowStatus("Conferindo a chave...", false);
            _useKey.Enabled = _login.Enabled = false;
            var problem = await CheckKeyAsync(VitryServer.Api, token);
            if (IsDisposed) return;
            _useKey.Enabled = _login.Enabled = true;
            if (problem != null) { ShowStatus(problem, true); return; }
            SaveAndClose(token);
        }

        const string BadKey = "Chave não aceita. Copie a chave inteira no painel e cole aqui.";

        // null = chave aceita. Sem redirecionamento (o Bearer nunca sai para outro host) e com timeout de 15 s.
        static async Task<string> CheckKeyAsync(string apiUrl, string token)
        {
            try
            {
                using (var handler = new HttpClientHandler { AllowAutoRedirect = false })
                using (var http = new HttpClient(handler) { BaseAddress = new Uri(apiUrl), Timeout = DeviceClient.HttpTimeout })
                using (var request = new HttpRequestMessage(HttpMethod.Get, "/api/device/orders/pending"))
                {
                    request.Headers.Authorization = new System.Net.Http.Headers.AuthenticationHeaderValue("Bearer", token);
                    using (var response = await http.SendAsync(request))
                    {
                        if (response.IsSuccessStatusCode) return null;
                        int code = (int)response.StatusCode;
                        return code == 400 || code == 401 || code == 403 ? BadKey
                            : code == 429 ? "Muitas tentativas seguidas. Espere um minuto e tente de novo."
                            : "A Vitry está com problema agora (" + code + "). Tente de novo em instantes.";
                    }
                }
            }
            catch (FormatException) { return BadKey; } // texto colado errado (quebra de linha) nem vira cabeçalho: não é falha de internet
            catch (Exception ex)
            {
                Logger.Error("Conectar com a chave: não falou com o servidor", ex);
                return "Não foi possível falar com a Vitry. Confira a internet deste computador e tente de novo.";
            }
        }

        void SaveAndClose(string token)
        {
            AppSettings.Current.ApiBaseUrl = VitryServer.Api; // antes da chave: a chave nova nunca acompanha o endereço antigo
            AppSettings.Current.DeviceToken = token;
            if (!AppSettings.Save())
            {
                ShowStatus("Conectou, mas não foi possível salvar neste computador. Verifique as permissões da pasta do aplicativo.", true);
                return;
            }
            DialogResult = DialogResult.OK;
            Close();
        }

        void SetWaiting(bool waiting)
        {
            _login.Text = waiting ? "Abrir o navegador de novo" : LoginText;
            _loginHint.Text = waiting ? "Aguardando você autorizar no navegador..." : "O navegador abre na sua conta da Vitry. É só clicar em Autorizar.";
            _copyLink.Visible = _cancelLink.Visible = waiting;
        }

        void StopLogin()
        {
            var login = _pending;
            _pending = null;
            if (login != null) login.Dispose();
            if (!IsDisposed) SetWaiting(false);
        }

        void CopyLink()
        {
            if (_pending == null) return;
            try { Clipboard.SetText(_pending.Url); ShowStatus("Link copiado. Cole no navegador em que a Vitry está aberta, neste computador.", false); }
            catch (Exception) { ShowStatus("O Windows não deixou copiar agora. Tente de novo.", true); }
        }

        void ShowStatus(string text, bool problem)
        {
            _status.ForeColor = problem ? Theme.Danger : Theme.InkSoft;
            _status.Text = text;
        }

        // O navegador está na frente quando a resposta chega: traz o programa de volta.
        void BringBack()
        {
            if (WindowState == FormWindowState.Minimized) WindowState = FormWindowState.Normal;
            TopMost = true; Activate(); TopMost = false;
        }

        static bool OpenBrowser(string url)
        {
            try { Process.Start(new ProcessStartInfo(url) { UseShellExecute = true }); return true; }
            catch (Exception ex) { Logger.Error("Não abriu o navegador", ex); return false; }
        }
    }
}
