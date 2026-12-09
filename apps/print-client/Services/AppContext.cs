using System;
using MeuCardapio.PrintClient.Printing;

namespace MeuCardapio.PrintClient.Services
{
    // Container estático dos serviços compartilhados.
    public static class App
    {
        public static bool AutoStart { get; private set; }
        public static AudioPlayer Audio { get; private set; }
        public static DeviceClient Device { get; private set; }
        // Impressora Windows (GDI+). Em modo impressora virtual (VirtualPrinterFolder nas settings) o destino real
        // é VirtualPrintTarget e Printer só guarda a escolha da lista da tela.
        public static GdiPrintTarget Printer { get; private set; }
        public static IPrintTarget Target { get; private set; }
        public static PrintCoordinator Coordinator { get; private set; }

        public static void Init(string[] args)
        {
            AutoStart = false;
            foreach (var a in args ?? Array.Empty<string>())
                if (a.Trim().ToLowerInvariant() == "/autostart") AutoStart = true;

            Audio = new AudioPlayer();
            Audio.Init();

            Printer = new GdiPrintTarget
            {
                FontPoints = AppSettings.Current.FontSize,
                PaperMm = AppSettings.Current.PaperWidthMm,
            };
            if (!string.IsNullOrEmpty(AppSettings.Current.SelectedPrinter))
                SelectPrinterByName(AppSettings.Current.SelectedPrinter);

            Device = new DeviceClient { PollIntervalMs = 15000 };
            Target = IsVirtual
                ? new VirtualPrintTarget(System.IO.Path.Combine(AppSettings.Current.VirtualPrinterFolder, "Cozinha"), true) { FontPoints = AppSettings.Current.FontSize }
                : (IPrintTarget)Printer;
            Coordinator = new PrintCoordinator(Device, Target, () => AppSettings.Current.PaperWidthMm)
            {
                CounterCopy = () => AppSettings.Current.CounterCopyOfOrders,
            };
            ConfigureCounter();
        }

        public static bool IsVirtual => !string.IsNullOrWhiteSpace(AppSettings.Current.VirtualPrinterFolder);
        public const string VirtualCounter = "(virtual) Balcão";

        // Impressora do balcão a partir de AppSettings.CounterPrinter. Vazio ou igual à da cozinha = sem balcão separado (tudo na cozinha).
        // Chamado na abertura e sempre que a escolha muda na tela; vale para o próximo tíquete.
        public static void ConfigureCounter()
        {
            var name = AppSettings.Current.CounterPrinter ?? "";
            if (IsVirtual)
            {
                Coordinator.Counter = name.Length == 0 ? null
                    : new VirtualPrintTarget(System.IO.Path.Combine(AppSettings.Current.VirtualPrinterFolder, "Balcao"), true) { FontPoints = AppSettings.Current.FontSize };
                return;
            }
            if (name.Length == 0 || string.Equals(name, AppSettings.Current.SelectedPrinter, StringComparison.OrdinalIgnoreCase)) { Coordinator.Counter = null; return; }
            var counter = new GdiPrintTarget { FontPoints = AppSettings.Current.FontSize, PaperMm = AppSettings.Current.PaperWidthMm };
            var list = GdiPrintTarget.InstalledNames();
            int idx = Array.FindIndex(list, n => string.Equals(n, name, StringComparison.OrdinalIgnoreCase));
            if (idx < 0) { Coordinator.Counter = null; return; } // impressora sumiu do Windows: cai na da cozinha (melhor sair lá do que não sair)
            counter.SelectPrinter(idx);
            Coordinator.Counter = counter;
        }

        public static void SelectPrinterByName(string name)
        {
            var list = MeuCardapio.PrintClient.Printing.GdiPrintTarget.InstalledNames();
            for (int i = 0; i < list.Length; i++)
            {
                if (string.Equals(list[i], name, StringComparison.OrdinalIgnoreCase))
                {
                    Printer.SelectPrinter(i);
                    return;
                }
            }
        }

        public static void StartListeners()
        {
            try { Device.Start(); } catch (Exception ex) { Console.WriteLine(ex.Message); }
        }

        public static void Shutdown()
        {
            try { Updater.DiscardPending(); } catch { }
            try { Device?.Dispose(); } catch { }
            try { Audio?.Dispose(); } catch { }
        }
    }
}
