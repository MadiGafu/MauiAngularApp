namespace PlacesLibrary.Models;

public sealed class WikipediaSummary
{
    public required string Title { get; init; }
    public required string Extract { get; init; }
    public required string Url { get; init; }
}
