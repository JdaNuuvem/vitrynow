using System;
using System.Threading.Tasks;
using MeuCardapio.PrintClient.Models;
using MeuCardapio.PrintClient.Printing;

namespace MeuCardapio.PrintClient.Services
{
    // Liga o que o DeviceClient entrega (PrintableOrder) ao que sai no papel, sem depender de WinForms:
    // monta o tíquete, imprime no destino (impressora Windows ou virtual) e fecha o ciclo com o ledger
    // (RecordPrinted síncrono antes de qualquer outra coisa; ack em outra thread; falha vira "sem imprimir").
    // A MainForm só mostra as mensagens; o harness de testes usa a mesma classe com impressora virtual.
    public sealed class PrintCoordinator
    {
        readonly DeviceClient _device;
        readonly IPrintTarget _target;
        readonly Func<int> _paperMm;
        readonly TimeZoneInfo _timeZone;
        readonly object _printLock = new object();

        // Impressora do balcão (null = mesma da cozinha). O comprovante do cliente vai para ela; com CounterCopy ligado, o pedido novo
        // sai também nela. A via do balcão é EXTRA: se ela falhar, o pedido conta como impresso (a cozinha recebeu) e o erro só vai para a tela.
        public IPrintTarget Counter { get; set; }
        public Func<bool> CounterCopy { get; set; } = () => false;

        // Mensagem curta para o lojista (toast) e para o log.
        public event Action<string> Message;

        // timeZone: fuso para a data do tíquete (null = o do computador; a API ainda não informa o da loja).
        public PrintCoordinator(DeviceClient device, IPrintTarget target, Func<int> paperMm, TimeZoneInfo timeZone = null)
        {
            _device = device; _target = target; _paperMm = paperMm; _timeZone = timeZone;
        }

        // Chamar quando o DeviceClient entrega um pedido (TicketReady). Síncrono até o papel sair.
        // Nome do tíquete para a tela e o log (o lojista entende "aviso de cancelamento", não ORDER_CANCEL_NOTICE).
        // Nome do arquivo na impressora virtual: número do pedido + tipo, para conferir sem abrir cada um.
        public static string FileTag(PrintableOrder order)
        {
            string kind = order.IsTest ? "teste" : order.CancelNotice == true ? "cancelamento" : order.CustomerReceipt == true ? "comprovante" : order.Reprint ? "2a-via" : "pedido";
            return string.IsNullOrEmpty(order.Code) ? kind : order.Code + "-" + kind;
        }

        public static string KindLabel(PrintableOrder order)
        {
            if (order.IsTest) return "teste de impressão";
            if (order.CancelNotice == true) return "aviso de cancelamento do pedido";
            if (order.CustomerReceipt == true) return "comprovante do cliente do pedido";
            if (order.Reprint) return "2ª via do pedido";
            return "pedido novo";
        }

        public void Handle(PrintableOrder order)
        {
            if (order == null) return;
            string where = "na cozinha";
            try
            {
                // Tiquete sem itens e total zero e malformado: sai "SEM COBRANCA", mas fica registrado (o dono pode conferir no painel).
                var alertOrderId = order.SourceOrderId ?? order.OrderId;
                if (TicketBuilder.IsNothingToChargeConflict(order)) _device.ReportAlert(DeviceAlertCode.NothingToChargeConflict, alertOrderId);
                if (TicketBuilder.IsNothingToChargeInvalid(order)) _device.ReportAlert(DeviceAlertCode.NothingToChargeInvalid, alertOrderId);
                if (TicketBuilder.IsEmptyZeroTicket(order)) _device.ReportAlert(DeviceAlertCode.EmptyZeroTicket, alertOrderId);
                if (TicketBuilder.IsNothingToChargeConflict(order)) Logger.Info("AVISO: pedido #" + order.Code + ": o servidor disse 'nada a cobrar' mas o total nao chegou presente e igual a zero; impresso pela regra normal (cobra). Conferir no painel.");
                if (TicketBuilder.IsNothingToChargeInvalid(order)) Logger.Info("AVISO: pedido #" + order.Code + ": o campo nothingToCharge chegou com valor que nao e booleano; impresso pela regra normal (cobra). Conferir no painel.");
                if (TicketBuilder.IsEmptyZeroTicket(order)) Logger.Info("AVISO: pedido #" + order.Code + " sem itens e com total zero; impresso como SEM COBRANCA. Conferir no painel.");
                var doc = TicketBuilder.Build(order, _paperMm(), _timeZone);
                doc.FileTag = FileTag(order);
                // Uma impressão por vez: o spooler/PrintDocument e a consulta WMI não são para uso concorrente, e
                // dois tíquetes não podem se misturar. Chamado fora da thread da interface (ver MainForm).
                bool receipt = order.CustomerReceipt == true;
                var main = receipt && Counter != null ? Counter : _target;
                lock (_printLock) { main.Print(doc); }
                where = main == Counter ? "no balcão" : "na cozinha";
                if (!receipt && Counter != null && order.CancelNotice != true && !order.IsTest && !order.Reprint && CounterCopy())
                {
                    try { lock (_printLock) { Counter.Print(doc); } where = "na cozinha e no balcão"; }
                    catch (Exception copyError) { Message?.Invoke("A via do balcão do pedido #" + order.Code + " não saiu (a cozinha recebeu): " + copyError.Message); }
                }
            }
            catch (Exception ex)
            {
                // Falhou: o pedido continua pendente na API e volta depois do recuo do ledger
                // (15 s, 30 s, ... 5 min), sem novo alerta sonoro; entra no indicador "sem imprimir".
                // Ao servidor vai só o CÓDIGO (lista fechada); ex.Message (pode ter nome de impressora, caminho, usuário) fica local.
                var pf = ex as PrinterUnavailableException;
                _device.ReportPrintFailed(order.OrderId, order.Code, pf == null ? PrintFailure.Other : PrintFailure.Normalize(pf.Code));
                var msg = "Erro na impressão do pedido #" + order.Code + ": " + ex.Message;
                Message?.Invoke(msg);
                return;
            }

            // Imprimiu. No disco AGORA (síncrono), antes de toast, log ou rede (PC-06 a): se o processo cair a
            // seguir, o pedido NÃO é reimpresso. Só o aviso à API vai para outra thread; se falhar, o ack é
            // repetido no próximo ciclo.
            _device.RecordPrinted(order.OrderId);
            Task.Run(() => _device.AckPrintedAsync(order.OrderId));
            Message?.Invoke("Impresso " + where + ": " + KindLabel(order) + " #" + order.Code);
        }
    }
}
