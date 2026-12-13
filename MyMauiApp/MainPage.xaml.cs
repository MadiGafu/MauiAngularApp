using Microsoft.Maui.Controls;
using Microsoft.Maui.Devices;
using Microsoft.Maui.Storage;
using MyMauiApp.Data;
using PlacesLibrary.Providers;
using PlacesLibrary.Services;
using System.Diagnostics;
using System.Text.Json;
#if WINDOWS
using WebView2 = Microsoft.UI.Xaml.Controls.WebView2;
using Microsoft.Web.WebView2.Core;
#endif

namespace MyMauiApp;

public partial class MainPage : ContentPage
{
    private static readonly JsonSerializerOptions BridgeJsonOptions = new(JsonSerializerDefaults.Web);
#if WINDOWS
    private readonly WebView webView = new();
#else
    private readonly HybridWebView webView = new();
#endif
    private readonly TripDatabase _tripDatabase;
    private readonly NominatimProvider _nominatim;
    private readonly PlaceAggregator _places;
    private readonly WikipediaProvider _wikipedia;

    public MainPage(TripDatabase tripDatabase, NominatimProvider nominatim, WikipediaProvider wikipedia, PlaceAggregator places)
    {
        _tripDatabase = tripDatabase;
        _nominatim = nominatim;
        _places = places;
        _wikipedia = wikipedia;
        InitializeComponent();
#if WINDOWS
        webView.Loaded += OnWebViewLoaded;
        webView.Navigated += OnWebViewNavigated;
#else
        webView.RawMessageReceived += async (_, args) =>
            await MainThread.InvokeOnMainThreadAsync(() => HandleMessageAsync(args.Message));
#endif
        webViewHost.Children.Insert(0, webView);
    }

#if WINDOWS
    private async void OnWebViewLoaded(object? sender, EventArgs e)
    {
        try
        {
            var assetsDirectory = Path.Combine(AppContext.BaseDirectory, "wwwroot");
            var indexPath = Path.Combine(assetsDirectory, "index.html");
            if (!File.Exists(indexPath))
            {
                throw new FileNotFoundException("Soubor Angular index.html nebyl nalezen.", indexPath);
            }

            if (webView.Handler?.PlatformView is not WebView2 platformView)
            {
                throw new InvalidOperationException("Ovládací prvek WebView2 není připraven.");
            }

            await platformView.EnsureCoreWebView2Async();
            platformView.CoreWebView2.Settings.UserAgent +=
                " MauiAngularApp/1.0 (+https://github.com/MadiGafu/MauiAngularApp)";
            platformView.CoreWebView2.SetVirtualHostNameToFolderMapping(
                "appassets.example",
                assetsDirectory,
                CoreWebView2HostResourceAccessKind.Allow);
            var tripImagesDirectory = Path.Combine(FileSystem.AppDataDirectory, "trip-images");
            Directory.CreateDirectory(tripImagesDirectory);
            platformView.CoreWebView2.SetVirtualHostNameToFolderMapping(
                "tripimages.example",
                tripImagesDirectory,
                CoreWebView2HostResourceAccessKind.Allow);
            platformView.CoreWebView2.WebMessageReceived -= OnWindowsMessageReceived;
            platformView.CoreWebView2.WebMessageReceived += OnWindowsMessageReceived;
            platformView.CoreWebView2.NavigationStarting -= OnWindowsNavigationStarting;
            platformView.CoreWebView2.NavigationStarting += OnWindowsNavigationStarting;
            platformView.CoreWebView2.NewWindowRequested -= OnWindowsNewWindowRequested;
            platformView.CoreWebView2.NewWindowRequested += OnWindowsNewWindowRequested;
            webView.Source = "https://appassets.example/index.html";
        }
        catch (Exception ex)
        {
            webViewError.Text = $"Nepodařilo se připravit rozhraní: {ex.Message}";
            webViewError.IsVisible = true;
        }
    }

    private async void OnWindowsMessageReceived(CoreWebView2 sender, CoreWebView2WebMessageReceivedEventArgs args)
    {
        if (IsAppAddress(args.Source))
        {
            await HandleMessageAsync(args.TryGetWebMessageAsString());
        }
    }

    private async void OnWindowsNavigationStarting(CoreWebView2 sender, CoreWebView2NavigationStartingEventArgs args)
    {
        if (IsAppAddress(args.Uri)) return;

        args.Cancel = true;
        await OpenExternalLinkAsync(args.Uri);
    }

    private async void OnWindowsNewWindowRequested(CoreWebView2 sender, CoreWebView2NewWindowRequestedEventArgs args)
    {
        args.Handled = true;
        await OpenExternalLinkAsync(args.Uri);
    }

    private static bool IsAppAddress(string? address) =>
        Uri.TryCreate(address, UriKind.Absolute, out var uri)
        && uri.Scheme == Uri.UriSchemeHttps
        && uri.Host == "appassets.example"
        && uri.IsDefaultPort;

    private void OnWebViewNavigated(object? sender, WebNavigatedEventArgs args)
    {
        webViewError.IsVisible = args.Result != WebNavigationResult.Success;
        webViewError.Text = "Nepodařilo se načíst rozhraní aplikace.";
    }
#endif

    private void OnRefreshClicked(object sender, EventArgs e)
    {
#if WINDOWS
        webView.Reload();
#elif ANDROID
        (webView.Handler?.PlatformView as Android.Webkit.WebView)?.Reload();
#elif IOS || MACCATALYST
        (webView.Handler?.PlatformView as WebKit.WKWebView)?.Reload();
#endif
    }

    private static Task<bool> OpenExternalLinkAsync(string? address)
    {
        if (!Uri.TryCreate(address, UriKind.Absolute, out var uri)
            || (uri.Scheme != Uri.UriSchemeHttps && uri.Scheme != Uri.UriSchemeHttp))
        {
            return Task.FromResult(false);
        }

        return Browser.Default.OpenAsync(uri, BrowserLaunchMode.External);
    }

    private async void OnOpenDatabaseFolderClicked(object sender, EventArgs e)
    {
        var exists = File.Exists(_tripDatabase.DatabasePath);
        var message = $"Soubor: {_tripDatabase.DatabasePath}\n\n"
            + (exists
                ? "Databáze itinerářů je vytvořena."
                : "Databáze se vytvoří po načtení itinerářů.")
            + "\n\nChcete otevřít složku s databází?";
        if (!await DisplayAlertAsync("Umístění databáze", message, "Otevřít složku", "Zavřít"))
        {
            return;
        }

#if WINDOWS
        try
        {
            Process.Start(new ProcessStartInfo
            {
                FileName = "explorer.exe",
                Arguments = $"\"{FileSystem.AppDataDirectory}\"",
                UseShellExecute = true,
            });
        }
        catch (Exception ex)
        {
            await DisplayAlertAsync(
                "Složku se nepodařilo otevřít",
                $"Otevřete tuto cestu ručně:\n{FileSystem.AppDataDirectory}\n\n{ex.Message}",
                "OK");
        }
#else
        await DisplayAlertAsync(
            "Umístění databáze",
            $"Otevřete tuto složku ve správci souborů:\n{FileSystem.AppDataDirectory}",
            "OK");
#endif
    }

    private async Task HandleMessageAsync(string? json)
    {
        if (string.IsNullOrWhiteSpace(json)) return;

        string? requestId = null;
        try
        {
            using var document = JsonDocument.Parse(json);
            var root = document.RootElement;
            requestId = root.GetProperty("id").GetString();
            if (string.IsNullOrWhiteSpace(requestId)) return;
            var result = await HandleRequestAsync(root.GetProperty("payload"));
            SendToAngular(new { id = requestId, payload = new { result } });
        }
        catch (Exception ex)
        {
            if (requestId is not null)
            {
                SendToAngular(new { id = requestId, payload = new { error = ex.Message } });
            }
        }
    }

    private async Task<object?> HandleRequestAsync(JsonElement payload)
    {
        var action = payload.GetProperty("action").GetString();
        switch (action)
        {
            case "initialize":
                return JsonSerializer.Deserialize<JsonElement>(
                    await _tripDatabase.InitializeAndLoadAsync(RequiredText(payload, "legacyTripsJson")));
            case "saveTrips":
                await _tripDatabase.SaveTripsAsync(payload.GetProperty("trips").GetRawText());
                return true;
            case "deleteTrip":
                await _tripDatabase.DeleteTripAsync(RequiredText(payload, "tripId"));
                return true;
            case "pickTripImage":
                return await PickTripImageAsync();
            case "searchPlaces":
                return await _places.SearchAsync(RequiredText(payload, "query"));
            case "findPlaceWikipedia":
                return await _places.FindWikipediaAsync(
                    RequiredText(payload, "name"), OptionalText(payload, "wikipediaPageTitle"),
                    OptionalText(payload, "osmType"),
                    payload.TryGetProperty("osmId", out var osmId) && osmId.ValueKind == JsonValueKind.Number
                        ? osmId.GetInt64() : null);
            case "openExternal":
                return await OpenExternalLinkAsync(RequiredText(payload, "url"));
            case "findLinkedWikipediaTitle":
                return await _nominatim.FindLinkedCzechWikipediaTitleAsync(
                    RequiredText(payload, "osmType"), payload.GetProperty("osmId").GetInt64());
            case "findWikipediaSummary":
                var linkedPageTitle = payload.TryGetProperty("linkedPageTitle", out var linkedPage)
                    ? linkedPage.GetString()
                    : null;
                return await _wikipedia.FindSummaryAsync(
                    RequiredText(payload, "placeName"), linkedPageTitle);
            default:
                throw new JsonException($"Neznámý požadavek: {action}.");
        }
    }

    private static string RequiredText(JsonElement payload, string property) =>
        payload.GetProperty(property).GetString() ?? throw new JsonException($"Chybí hodnota {property}.");

    private static string? OptionalText(JsonElement payload, string property) =>
        payload.TryGetProperty(property, out var value) ? value.GetString() : null;

    private static async Task<string?> PickTripImageAsync()
    {
        var image = await FilePicker.Default.PickAsync(new PickOptions
        {
            PickerTitle = "Vyberte obrázek projektu",
            FileTypes = FilePickerFileType.Images,
        });
        if (image is null)
        {
            return null;
        }

        var extension = Path.GetExtension(image.FileName).ToLowerInvariant();
        var contentType = extension switch
        {
            ".jpg" or ".jpeg" => "image/jpeg",
            ".png" => "image/png",
            ".webp" => "image/webp",
            _ => throw new InvalidOperationException("Vyberte obrázek ve formátu JPG, PNG nebo WebP."),
        };
        var isWindows = DeviceInfo.Platform == DevicePlatform.WinUI;
        var maximumImageSize = isWindows ? 12L * 1024 * 1024 : 2L * 1024 * 1024;
        await using var source = await image.OpenReadAsync();
        if (!isWindows)
        {
            using var imageBytes = new MemoryStream();
            var buffer = new byte[81920];
            long totalBytes = 0;
            int bytesRead;
            while ((bytesRead = await source.ReadAsync(buffer)) > 0)
            {
                totalBytes += bytesRead;
                if (totalBytes > maximumImageSize)
                {
                    throw new InvalidOperationException("Obrázek je příliš velký. Maximální velikost je 2 MB.");
                }
                await imageBytes.WriteAsync(buffer.AsMemory(0, bytesRead));
            }

            return $"data:{contentType};base64,{Convert.ToBase64String(imageBytes.ToArray())}";
        }

        var imagesDirectory = Path.Combine(FileSystem.AppDataDirectory, "trip-images");
        Directory.CreateDirectory(imagesDirectory);
        var fileName = $"{Guid.NewGuid():N}{extension}";
        var destinationPath = Path.Combine(imagesDirectory, fileName);
        var temporaryPath = destinationPath + ".tmp";

        try
        {
            await using (var destination = new FileStream(
                temporaryPath,
                FileMode.CreateNew,
                FileAccess.Write,
                FileShare.None,
                81920,
                useAsync: true))
            {
                var buffer = new byte[81920];
                long totalBytes = 0;
                int bytesRead;
                while ((bytesRead = await source.ReadAsync(buffer)) > 0)
                {
                    totalBytes += bytesRead;
                    if (totalBytes > maximumImageSize)
                    {
                        throw new InvalidOperationException("Obrázek je příliš velký. Maximální velikost je 12 MB.");
                    }
                    await destination.WriteAsync(buffer.AsMemory(0, bytesRead));
                }
                await destination.FlushAsync();

            }

            File.Move(temporaryPath, destinationPath);
            return $"https://tripimages.example/{Uri.EscapeDataString(fileName)}";
        }
        catch
        {
            if (File.Exists(temporaryPath))
            {
                File.Delete(temporaryPath);
            }
            throw;
        }
    }

    private void SendToAngular(object response)
    {
        var json = JsonSerializer.Serialize(response, BridgeJsonOptions);
#if WINDOWS
        var platformView = webView.Handler?.PlatformView as WebView2;
        if (IsAppAddress(platformView?.CoreWebView2?.Source))
        {
            platformView!.CoreWebView2.PostWebMessageAsString(json);
        }
#else
        webView.SendRawMessage(json);
#endif
    }
}
