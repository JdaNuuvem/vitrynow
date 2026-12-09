using System;
using System.Drawing;
using System.Net.Http;
using System.Threading.Tasks;
using System.Windows.Forms;
using MeuCardapio.PrintClient.Services;

namespace MeuCardapio.PrintClient.UI
{
    // Primeira tela: o lojista cola a URL da API e a "chave de impressora" (device token)
    // geradas no painel web da plataforma. Não há login com e-mail e senha.
    public class SetupForm : Form
    {
        readonly TextBox _apiUrl = new TextBox { Width = 380, Font = Theme.Font(10.5f), BorderStyle = BorderStyle.FixedSingle };
        // Máscara: a chave nunca aparece na tela (nem a digitada, nem a já salva).
        readonly TextBox _token = new TextBox { Width = 380, UseSystemPasswordChar = true, Font = Theme.Font(10.5f), BorderStyle = BorderStyle.FixedSingle };
        readonly Label _status = new Label { AutoSize = true, ForeColor = Theme.Danger, BackColor = Theme.Surface, Font = Theme.Font(9f), MaximumSize = new Size(380, 0) };
        readonly Button _connectBtn = Theme.Button("Conectar", true);

        public SetupForm()
        {
            Text = Brand.SetupTitle;
            ClientSize = new Size(444, 380);
            FormBorderStyle = FormBorderStyle.FixedSingle;
            MaximizeBox = false;
            StartPosition = FormStartPosition.CenterScreen;
            BackColor = Theme.Ivory;
            Font = Theme.Font(9.5f);

            var header = new Panel { Dock = DockStyle.Top, Height = 72, BackColor = Theme.Plum };
            var logo = new Label { Text = "vitry", AutoSize = true, Font = Theme.Font(20f, FontStyle.Bold), ForeColor = Theme.Guava, Location = new Point(18, 12) };
            var sub = new Label { Text = "Conectar este computador à sua loja", AutoSize = true, Font = Theme.Font(9f), ForeColor = Theme.Ivory, Location = new Point(22, 46) };
            header.Controls.AddRange(new Control[] { logo, sub });

            var card = new Card { Location = new Point(16, 88), Size = new Size(412, 276) };
            var l1 = Theme.Caption("Endereço do servidor"); l1.Location = new Point(16, 14);
            _apiUrl.Location = new Point(16, 38);
            _apiUrl.Text = AppSettings.Current.ApiBaseUrl;

            var l2 = Theme.Caption("Chave de impressora"); l2.Location = new Point(16, 76);
            _token.Location = new Point(16, 100);
            // Não preenche o valor salvo: só indica que existe. Em branco = manter a chave atual.
            bool hasToken = !string.IsNullOrEmpty(AppSettings.Current.DeviceToken);
            var h2 = Theme.Hint(hasToken
                ? "Já existe uma chave salva. Deixe em branco para manter."
                : "No painel: Impressoras > Gerar chave > Copiar chave. Cole aqui.");
            h2.Location = new Point(16, 128);

            _connectBtn.Location = new Point(16, 160);
            _connectBtn.Width = 380;
            _connectBtn.Height = 40;
            _connectBtn.Click += OnConnectClick;
            AcceptButton = _connectBtn;
            _status.Location = new Point(16, 212);

            card.Controls.AddRange(new Control[] { l1, _apiUrl, l2, _token, h2, _connectBtn, _status });
            Controls.AddRange(new Control[] { header, card });
        }

        async void OnConnectClick(object sender, EventArgs e)
        {
            _status.ForeColor = Theme.InkSoft;
            _status.Text = "Verificando...";
            _connectBtn.Enabled = false;

            string apiUrl = _apiUrl.Text.Trim().TrimEnd('/');
            string token = _token.Text.Trim();
            if (string.IsNullOrEmpty(token)) token = AppSettings.Current.DeviceToken ?? "";

            string urlProblem = ApiUrlPolicy.Validate(apiUrl);
            if (urlProblem != null)
            {
                _status.ForeColor = Theme.Danger;
                _status.Text = urlProblem;
                _connectBtn.Enabled = true;
                return;
            }
            if (string.IsNullOrEmpty(token))
            {
                _status.ForeColor = Theme.Danger; _status.Text = "Informe a chave de impressora.";
                _connectBtn.Enabled = true;
                return;
            }

            try
            {
                // Sem redirecionamento (o Bearer nunca sai para outro host) e com timeout de 15 s.
                using (var handler = new HttpClientHandler { AllowAutoRedirect = false })
                using (var http = new HttpClient(handler) { BaseAddress = new Uri(apiUrl), Timeout = DeviceClient.HttpTimeout })
                {
                    http.DefaultRequestHeaders.Authorization =
                        new System.Net.Http.Headers.AuthenticationHeaderValue("Bearer", token);
                    var response = await http.GetAsync("/api/device/orders/pending");
                    _status.ForeColor = Theme.Danger;
                    if (!response.IsSuccessStatusCode)
                    {
                        int code = (int)response.StatusCode;
                        _status.Text = code == 401 || code == 403 ? "Chave não aceita. Copie a chave de novo no painel (inteira) e cole aqui."
                            : code == 404 ? "Esse endereço não é do servidor Vitry. Confira o endereço."
                            : code == 429 ? "Muitas tentativas seguidas. Espere um minuto e tente de novo."
                            : code >= 500 ? "O servidor está com problema agora (" + code + "). Tente de novo em instantes."
                            : "O servidor recusou a conexão (" + code + "). Confira o endereço e a chave.";
                        _connectBtn.Enabled = true;
                        return;
                    }
                }

                AppSettings.Current.ApiBaseUrl = apiUrl;
                AppSettings.Current.DeviceToken = token;
                if (!AppSettings.Save())
                {
                    _status.Text = "Conectou, mas não foi possível salvar a configuração neste computador. Verifique as permissões da pasta do aplicativo.";
                    _connectBtn.Enabled = true;
                    return;
                }

                DialogResult = DialogResult.OK;
                Close();
            }
            catch (Exception ex)
            {
                _status.ForeColor = Theme.Danger;
                _status.Text = "Não foi possível falar com o servidor. Confira o endereço e se a internet está funcionando. (" + ex.Message + ")";
                _connectBtn.Enabled = true;
            }
        }
    }
}
