using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Net;
using System.Net.Sockets;
using MeuCardapio.PrintClient.Services;
using Newtonsoft.Json.Linq;

namespace MeuCardapio.PrintClient
{
    // Login pelo navegador (BrowserLogin real contra a API falsa, com pedidos HTTP de verdade no lugar do navegador)
    // e troca de conexao com o app aberto.
    static class SelfTestLogin
    {
        const string Web = "https://painel.exemplo.com";
        static void Check(string label, bool cond) { SelfTest.Check(label, cond); }

        public static void Run()
        {
            Server();
            HappyPath();
            Refusals();
            CancelFreesPort();
            SwitchConnection();
        }

        static void Server()
        {
            Check("servidor: padrao e a Vitry em producao (https)", VitryServer.Production == "https://app.vitryfood.com.br" && VitryServer.Resolve(null) == VitryServer.Production && VitryServer.Resolve("") == VitryServer.Production);
            Check("servidor: endereco inseguro nunca vale, cai em producao", VitryServer.Resolve("http://golpe.com") == VitryServer.Production && VitryServer.Resolve("lixo") == VitryServer.Production);
            Check("servidor: localhost aceito (so por variavel de ambiente, dev)", VitryServer.Resolve("http://localhost:3001/") == "http://localhost:3001");
            Check("login: PKCE confere com o exemplo da RFC 7636", BrowserLogin.Challenge("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk") == "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM");
        }

        static Dictionary<string, string> Query(string url)
        {
            return new Uri(url).Query.TrimStart('?').Split('&').Select(x => x.Split('=')).ToDictionary(x => x[0], x => Uri.UnescapeDataString(x[1]));
        }

        // O "navegador": devolve "status|corpo".
        static string Get(string url)
        {
            try
            {
                var req = (HttpWebRequest)WebRequest.Create(url); req.Timeout = 20000; req.Proxy = null;
                using (var res = (HttpWebResponse)req.GetResponse()) using (var r = new StreamReader(res.GetResponseStream())) return (int)res.StatusCode + "|" + r.ReadToEnd();
            }
            catch (WebException ex)
            {
                using (var res = ex.Response as HttpWebResponse) return res == null ? "0|" + ex.Status : (int)res.StatusCode + "|";
            }
        }

        static void HappyPath()
        {
            using (var api = new FakeApi())
            using (var login = new BrowserLogin("http://127.0.0.1:" + api.Port, Web, "PC BALC\u00C3O"))
            {
                var q = Query(login.Url);
                var root = "http://127.0.0.1:" + login.Port;
                var back = root + BrowserLogin.ReturnPath;
                Check("login: abre a pagina do painel com porta, estado, desafio e nome do computador",
                    login.Url.StartsWith(Web + "/conectar-impressora?", StringComparison.Ordinal) && q["porta"] == login.Port.ToString() && q["estado"].Length == 43 && q["desafio"].Length == 43 && q["computador"] == "PC BALC\u00C3O");

                using (var idle = new TcpClient("127.0.0.1", login.Port)) // conexao de reserva do navegador: aberta e muda
                {
                    Check("login: outra pagina (favicon) e 404 e nao encerra", Get(root + "/favicon.ico").StartsWith("404") && !login.Completion.IsCompleted);
                    Check("login: volta com estado errado e recusada, sem falar com a API e sem derrubar o login", Get(back + "?code=roubado&state=" + new string('x', 43)).StartsWith("400") && api.ExchangeCalls == 0 && !login.Completion.IsCompleted);

                    var page = Get(back + "?code=codigo-unico&state=" + q["estado"]);
                    bool done = login.Completion.Wait(20000);
                    Check("login: troca o codigo pela chave e diz a loja", done && login.Completion.Result.Ok && login.Completion.Result.Token == "mcd_nova" && login.Completion.Result.StoreName == "Loja <Teste>");
                    Check("login: pagina final diz a loja, com o nome escapado, e nunca mostra a chave", page.StartsWith("200") && page.Contains("Loja &lt;Teste&gt;") && !page.Contains("mcd_nova"));
                }
                var sent = JObject.Parse(api.ExchangeBody(0));
                Check("login: o segredo so aparece na troca e confere com o desafio", (string)sent["code"] == "codigo-unico" && BrowserLogin.Challenge((string)sent["verifier"]) == q["desafio"] && !login.Url.Contains((string)sent["verifier"]));
                Check("login: recarregar a pagina nao troca de novo", Get(back + "?code=codigo-unico&state=" + q["estado"]).StartsWith("200") && api.ExchangeCalls == 1);
            }
        }

        static void Refusals()
        {
            using (var api = new FakeApi())
            {
                var baseUrl = "http://127.0.0.1:" + api.Port;
                using (var login = new BrowserLogin(baseUrl, Web, "PC"))
                {
                    Get("http://127.0.0.1:" + login.Port + "/retorno?error=access_denied&state=" + Query(login.Url)["estado"]);
                    Check("login: Cancelar no navegador encerra com aviso, sem falar com a API", login.Completion.Wait(20000) && !login.Completion.Result.Ok && login.Completion.Result.Error.Contains("cancelada") && api.ExchangeCalls == 0);
                }
                api.ExchangeStatus = 400; api.ExchangeReply = "{\"error\":\"Esta autorizacao venceu.\",\"code\":\"PRINTER_LINK_INVALID\"}";
                using (var login = new BrowserLogin(baseUrl, Web, "PC"))
                {
                    var page = Get("http://127.0.0.1:" + login.Port + "/retorno?code=c&state=" + Query(login.Url)["estado"]);
                    Check("login: a frase do servidor chega na pagina e no programa", login.Completion.Wait(20000) && login.Completion.Result.Error == "Esta autorizacao venceu." && page.Contains("Esta autorizacao venceu."));
                }
                api.ExchangeStatus = 502; api.ExchangeReply = "<html>proxy</html>";
                using (var login = new BrowserLogin(baseUrl, Web, "PC"))
                {
                    Get("http://127.0.0.1:" + login.Port + "/retorno?code=c&state=" + Query(login.Url)["estado"]);
                    Check("login: servidor fora (resposta que nao e JSON) vira aviso, nao queda", login.Completion.Wait(20000) && !login.Completion.Result.Ok && login.Completion.Result.Error.Contains("502"));
                }
            }
        }

        static void CancelFreesPort()
        {
            var login = new BrowserLogin("http://127.0.0.1:9", Web, "PC");
            int port = login.Port;
            login.Dispose();
            bool closed = false;
            try { using (new TcpClient("127.0.0.1", port)) { } } catch (SocketException) { closed = true; }
            Check("login: cancelar encerra a espera e fecha a porta", login.Completion.IsCanceled && closed);
        }

        // Conectar em outra loja com o app aberto: polling E tempo real passam para a conexao nova na hora, sem reabrir.
        // Intervalos enormes: so o RetryNow pode ter causado a troca.
        static void SwitchConnection()
        {
            using (var old = new FakeApi())
            using (var fresh = new FakeApi())
            {
                old.WsMode = fresh.WsMode = "accept";
                var settings = new AppSettings { ApiBaseUrl = "http://127.0.0.1:" + old.Port, DeviceToken = "mcd_velha" };
                using (var dc = new DeviceClient(new PrintLedger(null), settings) { PollIntervalMs = 600000, WsRetryMs = 600000 })
                {
                    dc.Start();
                    bool connected = SelfTestUtil.WaitFor(() => old.OpenSockets == 1 && old.PendingCalls >= 1, 30000);
                    settings.ApiBaseUrl = "http://127.0.0.1:" + fresh.Port; settings.DeviceToken = "mcd_nova";
                    dc.RetryNow();
                    bool moved = SelfTestUtil.WaitFor(() => fresh.OpenSockets == 1 && old.OpenSockets == 0 && fresh.PendingCalls >= 1, 30000);
                    Check("trocar de loja: polling e tempo real vao para a conexao nova na hora", connected && moved);
                    Check("trocar de loja: so a chave nova no servidor novo, e ela nunca vai para o antigo", fresh.Count("auth=Bearer mcd_nova") >= 2 && fresh.Count("mcd_velha") == 0 && old.Count("mcd_nova") == 0);
                }
            }
        }
    }
}
