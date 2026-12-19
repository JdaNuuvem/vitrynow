using System;
using System.IO;
using System.Net;
using System.Net.Http;
using System.Net.Sockets;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using Newtonsoft.Json.Linq;

namespace MeuCardapio.PrintClient.Services
{
    public sealed class BrowserLoginResult
    {
        public string Token { get; set; }
        public string StoreName { get; set; }
        public string Error { get; set; }      // frase para o lojista
        public bool Ok { get { return !string.IsNullOrEmpty(Token); } }
    }

    // Login pelo navegador do sistema (RFC 8252 + PKCE, RFC 7636): o app abre {painel}/conectar-impressora, o dono autoriza e o
    // navegador volta para http://127.0.0.1:<porta>/retorno com um código de uso único. O app troca o código pela chave de
    // impressora mostrando o `verifier`, que nunca saiu deste processo: a chave não passa pelo navegador, e o código sozinho
    // (histórico, link repassado) não serve para nada. TcpListener em vez de HttpListener: não exige permissão de administrador.
    public sealed class BrowserLogin : IDisposable
    {
        public const string ReturnPath = "/retorno";
        const int MaxRequestBytes = 16384;
        static readonly TimeSpan ReadTimeout = TimeSpan.FromSeconds(10);

        readonly string _apiUrl;
        readonly string _verifier = RandomToken();
        readonly string _state = RandomToken();
        readonly TcpListener _listener;
        readonly CancellationTokenSource _stop = new CancellationTokenSource();
        readonly TaskCompletionSource<BrowserLoginResult> _done = new TaskCompletionSource<BrowserLoginResult>(TaskCreationOptions.RunContinuationsAsynchronously);
        int _answered;

        public string Url { get; private set; }
        public int Port { get; private set; }
        public Task<BrowserLoginResult> Completion { get { return _done.Task; } }

        public BrowserLogin(string apiUrl, string webUrl, string computerName)
        {
            _apiUrl = apiUrl.TrimEnd('/');
            _listener = new TcpListener(IPAddress.Loopback, 0); // só este computador alcança; porta livre escolhida pelo Windows
            _listener.Start();
            Port = ((IPEndPoint)_listener.LocalEndpoint).Port;
            Url = webUrl.TrimEnd('/') + "/conectar-impressora?porta=" + Port + "&estado=" + _state + "&desafio=" + Challenge(_verifier)
                + "&computador=" + Uri.EscapeDataString(computerName ?? "");
            Task.Run(() => AcceptLoopAsync());
        }

        async Task AcceptLoopAsync()
        {
            while (!_stop.IsCancellationRequested)
            {
                TcpClient client;
                try { client = await _listener.AcceptTcpClientAsync(); }
                catch (Exception) { return; } // fechado pelo Dispose
                // Cada conexão à parte: o navegador abre conexões de reserva que não mandam nada e não podem segurar a de verdade.
                var ignored = Task.Run(() => HandleAsync(client));
            }
        }

        async Task HandleAsync(TcpClient client)
        {
            BrowserLoginResult result = null;
            try
            {
                using (client)
                {
                    var stream = client.GetStream();
                    var target = await ReadTargetAsync(client, stream);
                    if (target == null) return;
                    Uri uri;
                    if (!Uri.TryCreate("http://127.0.0.1" + target, UriKind.Absolute, out uri) || uri.AbsolutePath != ReturnPath)
                    {
                        await WriteAsync(stream, 404, "Página não encontrada", "");
                        return;
                    }
                    if (!SameText(Query(uri, "state"), _state))
                    {
                        await WriteAsync(stream, 400, "Pedido não reconhecido", "Volte ao programa da impressora e clique em \"Entrar com a Vitry\" de novo.");
                        return; // não encerra: um pedido forjado não pode derrubar o login verdadeiro
                    }
                    if (Interlocked.Exchange(ref _answered, 1) != 0)
                    {
                        await WriteAsync(stream, 200, "Pode fechar esta página", "A resposta já chegou ao programa da impressora.");
                        return;
                    }
                    var code = Query(uri, "code");
                    result = string.IsNullOrEmpty(code)
                        ? new BrowserLoginResult { Error = "A conexão foi cancelada no navegador." }
                        : await ExchangeAsync(code);
                    if (result.Ok) await WriteAsync(stream, 200, "Impressora conectada", (result.StoreName.Length > 0 ? "Loja: " + result.StoreName + ". " : "") + "Pode fechar esta página e voltar ao programa.");
                    else await WriteAsync(stream, 200, "A impressora não foi conectada", result.Error);
                }
            }
            catch (Exception ex) { Logger.Error("Login pelo navegador: falha ao responder a página", ex); }
            finally { if (result != null) _done.TrySetResult(result); } // mesmo que a página não abra, a chave recebida vale
        }

        // Primeira linha do pedido HTTP ("GET /retorno?... HTTP/1.1"); lê até o fim dos cabeçalhos para o navegador não ver a conexão cair.
        static async Task<string> ReadTargetAsync(TcpClient client, NetworkStream stream)
        {
            var buffer = new byte[MaxRequestBytes];
            int total = 0;
            using (var timer = new Timer(_ => { try { client.Close(); } catch { } }, null, ReadTimeout, Timeout.InfiniteTimeSpan))
            {
                while (total < buffer.Length)
                {
                    int n;
                    try { n = await stream.ReadAsync(buffer, total, buffer.Length - total); }
                    catch (Exception) { return null; }
                    if (n == 0) return null;
                    total += n;
                    if (Encoding.ASCII.GetString(buffer, 0, total).Contains("\r\n\r\n")) break;
                }
            }
            var line = Encoding.ASCII.GetString(buffer, 0, total).Split(new[] { "\r\n" }, StringSplitOptions.None)[0].Split(' ');
            return line.Length == 3 && line[0] == "GET" && line[1].StartsWith("/", StringComparison.Ordinal) ? line[1] : null;
        }

        async Task<BrowserLoginResult> ExchangeAsync(string code)
        {
            try
            {
                using (var handler = new HttpClientHandler { AllowAutoRedirect = false })
                using (var http = new HttpClient(handler) { Timeout = DeviceClient.HttpTimeout })
                using (var content = new StringContent(new JObject { { "code", code }, { "verifier", _verifier } }.ToString(), Encoding.UTF8, "application/json"))
                using (var response = await http.PostAsync(_apiUrl + "/api/printer-link/exchange", content, _stop.Token))
                {
                    JObject body = null;
                    try { body = JObject.Parse(await response.Content.ReadAsStringAsync()); } catch (Exception) { } // página de erro de proxy: cai no aviso com o status
                    if (response.IsSuccessStatusCode && body != null && !string.IsNullOrEmpty((string)body["token"]))
                        return new BrowserLoginResult { Token = (string)body["token"], StoreName = (string)body["storeName"] ?? "" };
                    int status = (int)response.StatusCode;
                    var said = body != null && body["error"] != null && body["error"].Type == JTokenType.String ? (string)body["error"] : null;
                    Logger.Info("Login pelo navegador recusado pelo servidor (" + status + ")");
                    return new BrowserLoginResult { Error = status < 500 && said != null ? said : "A Vitry está com problema agora (" + status + "). Tente de novo em instantes." };
                }
            }
            catch (Exception ex)
            {
                Logger.Error("Login pelo navegador: não falou com o servidor", ex);
                return new BrowserLoginResult { Error = "Não foi possível falar com a Vitry. Confira a internet deste computador e tente de novo." };
            }
        }

        static async Task WriteAsync(Stream stream, int status, string title, string text)
        {
            var html = "<!doctype html><html lang=\"pt-BR\"><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width\"><title>Vitry Impressão</title>"
                + "<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#FFF4DF;font:16px/1.5 'Segoe UI',sans-serif;color:#371D31}"
                + "main{box-sizing:border-box;width:min(440px,calc(100% - 32px));padding:32px;border-radius:16px;background:#fff;border:1px solid #E4D9D6}"
                + "h1{margin:0 0 8px;font-size:26px;line-height:1.2}p{margin:0;color:#6C5965}</style>"
                + "<main><h1>" + WebUtility.HtmlEncode(title) + "</h1><p>" + WebUtility.HtmlEncode(text) + "</p></main></html>";
            var body = Encoding.UTF8.GetBytes(html);
            var head = Encoding.ASCII.GetBytes("HTTP/1.1 " + status + (status == 200 ? " OK" : " Error") + "\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: " + body.Length
                + "\r\nCache-Control: no-store\r\nReferrer-Policy: no-referrer\r\nContent-Security-Policy: default-src 'none'; style-src 'unsafe-inline'\r\nConnection: close\r\n\r\n");
            await stream.WriteAsync(head, 0, head.Length);
            await stream.WriteAsync(body, 0, body.Length);
            await stream.FlushAsync();
        }

        static string Query(Uri uri, string name)
        {
            foreach (var pair in uri.Query.TrimStart('?').Split('&'))
            {
                int eq = pair.IndexOf('=');
                if (eq > 0 && pair.Substring(0, eq) == name) return Uri.UnescapeDataString(pair.Substring(eq + 1));
            }
            return "";
        }

        static bool SameText(string a, string b)
        {
            if (a.Length != b.Length) return false;
            int diff = 0;
            for (int i = 0; i < a.Length; i++) diff |= a[i] ^ b[i];
            return diff == 0;
        }

        static string RandomToken()
        {
            var raw = new byte[32];
            using (var rng = RandomNumberGenerator.Create()) rng.GetBytes(raw);
            return Base64Url(raw);
        }

        public static string Challenge(string verifier)
        {
            using (var sha = SHA256.Create()) return Base64Url(sha.ComputeHash(Encoding.ASCII.GetBytes(verifier)));
        }

        static string Base64Url(byte[] raw) { return Convert.ToBase64String(raw).TrimEnd('=').Replace('+', '-').Replace('/', '_'); }

        // Cancelar (ou fechar a janela): solta a porta; uma volta tardia do navegador não encontra ninguém.
        public void Dispose()
        {
            _stop.Cancel();
            try { _listener.Stop(); } catch (Exception) { }
            _done.TrySetCanceled();
        }
    }
}
