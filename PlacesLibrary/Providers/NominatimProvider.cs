using System.Globalization;
using System.Text.Json;
using PlacesLibrary.Models;

namespace PlacesLibrary.Providers;

public sealed class NominatimProvider(HttpClient httpClient)
{
    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web)
    {
        PropertyNameCaseInsensitive = true,
    };
    private readonly SemaphoreSlim _requestGate = new(1, 1);
    private DateTimeOffset _lastRequestAt;

    public Task<IReadOnlyList<Place>> SearchAsync(string query, CancellationToken cancellationToken = default)
    {
        if (string.IsNullOrWhiteSpace(query))
        {
            throw new ArgumentException("Zadejte název nebo adresu místa.", nameof(query));
        }

        var uri = new UriBuilder("https://nominatim.openstreetmap.org/search")
        {
            Query = $"q={Uri.EscapeDataString(query.Trim())}&format=jsonv2&extratags=1&namedetails=1&limit=10",
        };
        return GetSearchResultsAsync(uri.Uri, cancellationToken);
    }

    public async Task<string?> FindLinkedCzechWikipediaTitleAsync(
        string osmType,
        long osmId,
        CancellationToken cancellationToken = default)
    {
        var osmPrefix = osmType.ToLowerInvariant() switch
        {
            "node" => "N",
            "way" => "W",
            "relation" => "R",
            _ => throw new ArgumentException("Neznámý typ OSM objektu.", nameof(osmType)),
        };
        var uri = new UriBuilder("https://nominatim.openstreetmap.org/lookup")
        {
            Query = $"osm_ids={osmPrefix}{osmId.ToString(CultureInfo.InvariantCulture)}&format=jsonv2&extratags=1",
        };
        var results = await GetSearchResultsAsync(uri.Uri, cancellationToken);
        var wikipediaTag = results.FirstOrDefault()?.ExtraTags?.Wikipedia?.Trim();
        return wikipediaTag?.StartsWith("cs:", StringComparison.OrdinalIgnoreCase) == true
            ? wikipediaTag[3..].Replace('_', ' ').Trim()
            : null;
    }

    private async Task<IReadOnlyList<Place>> GetSearchResultsAsync(
        Uri uri,
        CancellationToken cancellationToken)
    {
        using var timeout = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken);
        timeout.CancelAfter(TimeSpan.FromSeconds(10));
        await _requestGate.WaitAsync(timeout.Token);
        try
        {
            var wait = TimeSpan.FromSeconds(1) - (DateTimeOffset.UtcNow - _lastRequestAt);
            if (_lastRequestAt != default && wait > TimeSpan.Zero)
            {
                await Task.Delay(wait, timeout.Token);
            }

            using var response = await httpClient.GetAsync(uri, timeout.Token);
            _lastRequestAt = DateTimeOffset.UtcNow;
            response.EnsureSuccessStatusCode();
            await using var stream = await response.Content.ReadAsStreamAsync(timeout.Token);
            return await JsonSerializer.DeserializeAsync<List<Place>>(stream, JsonOptions, timeout.Token)
                ?? [];
        }
        catch (OperationCanceledException exception) when (!cancellationToken.IsCancellationRequested)
        {
            throw new TimeoutException("Vyhledávání míst přes Nominatim překročilo časový limit 10 sekund.", exception);
        }
        finally
        {
            _requestGate.Release();
        }
    }

}
