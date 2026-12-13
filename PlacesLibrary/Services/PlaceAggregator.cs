using PlacesLibrary.Models;
using PlacesLibrary.Providers;

namespace PlacesLibrary.Services;

public sealed class PlaceAggregator(NominatimProvider nominatim, WikipediaProvider wikipedia)
{
    public async Task<IReadOnlyList<Place>> SearchAsync(string query, CancellationToken cancellationToken = default)
    {
        var matches = await nominatim.SearchAsync(query, cancellationToken);
        var places = new List<Place>();
        var osmIds = new HashSet<(string, long)>();
        var wikidataIds = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        foreach (var place in matches)
        {
            if (place.OsmType is not ("node" or "way" or "relation") || place.OsmId <= 0)
            {
                continue;
            }
            var wikidataId = place.ExtraTags?.Wikidata?.Trim();
            if (!osmIds.Add((place.OsmType, place.OsmId)) ||
                (!string.IsNullOrEmpty(wikidataId) && !wikidataIds.Add(wikidataId)))
            {
                continue;
            }
            places.Add(place);
        }

        using var enrichment = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken);
        enrichment.CancelAfter(TimeSpan.FromSeconds(4));
        try
        {
            await Parallel.ForEachAsync(places, new ParallelOptions
            {
                CancellationToken = enrichment.Token,
                MaxDegreeOfParallelism = 3,
            }, async (place, token) =>
            {
                var wikiTag = place.ExtraTags?.Wikipedia?.Trim();
                if (wikiTag?.StartsWith("cs:", StringComparison.OrdinalIgnoreCase) != true) return;
                var title = wikiTag[3..].Replace('_', ' ').Trim();
                if (title.Length == 0) return;
                try
                {
                    place.Wikipedia = await wikipedia.FindSummaryAsync(title, title, token);
                }
                catch (Exception ex) when (ex is HttpRequestException or System.Text.Json.JsonException)
                {
                    // The map result is still useful if its optional article is unavailable.
                }
            });
        }
        catch (OperationCanceledException) when (!cancellationToken.IsCancellationRequested)
        {
            // Return the places and articles already loaded within the time budget.
        }
        return places;
    }

    public async Task<WikipediaSummary?> FindWikipediaAsync(string name, string? title, string? osmType, long? osmId)
    {
        if (string.IsNullOrWhiteSpace(title) && osmType is not null && osmId is > 0)
        {
            title = await nominatim.FindLinkedCzechWikipediaTitleAsync(osmType, osmId.Value);
            if (string.IsNullOrWhiteSpace(title)) return null;
        }
        return await wikipedia.FindSummaryAsync(name, title);
    }
}
