using System;
using System.Collections.Generic;
using System.Linq;
using Jellyfin.Data.Enums;
using Jellyfin.Database.Implementations.Entities;
using Jellyfin.Plugin.Shorts.Configuration;
using Jellyfin.Plugin.Shorts.Models;
using MediaBrowser.Controller.Entities;
using MediaBrowser.Controller.Library;
using MediaBrowser.Model.Entities;
using Microsoft.Extensions.Logging;

namespace Jellyfin.Plugin.Shorts.Services;

public class ShortsFeedService
{
    private readonly ILibraryManager _libraryManager;
    private readonly ILogger<ShortsFeedService> _logger;

    public ShortsFeedService(
        ILibraryManager libraryManager,
        ILogger<ShortsFeedService> logger)
    {
        _libraryManager = libraryManager;
        _logger = logger;
    }

    public ShortVideoFeedResult GetFeed(
        User? user,
        Guid? folderId,
        bool? recursive,
        int? limit,
        int? startIndex,
        bool? random,
        int? maxDurationMinutes,
        Guid? startItemId = null,
        int? seed = null,
        string? mediaFilter = null)
    {
        var opts = ResolveOptions(recursive, maxDurationMinutes, random);
        int takeCount = Math.Clamp(limit ?? opts.DefaultLimit, 1, 100);
        int skipIndex = Math.Max(startIndex ?? 0, 0);

        var (list, effectiveStartItemId) = BuildCandidateList(user, folderId, opts.Recursive, opts.DurationLimit, startItemId, mediaFilter);
        int totalCount = list.Count;

        if (totalCount > 0 && effectiveStartItemId.HasValue)
        {
            int anchorIdx = list.FindIndex(i => i.Id == effectiveStartItemId.Value);
            if (anchorIdx >= 0)
            {
                if (opts.Random)
                {
                    var anchorItem = list[anchorIdx];
                    list.RemoveAt(anchorIdx);
                    ShuffleItems(list, seed);
                    list.Insert(0, anchorItem);
                }
                else if (anchorIdx > 0)
                {
                    list = list.Skip(anchorIdx).Concat(list.Take(anchorIdx)).ToList();
                }
            }
            else if (opts.Random)
            {
                ShuffleItems(list, seed);
            }
        }
        else if (opts.Random && totalCount > 1)
        {
            ShuffleItems(list, seed);
        }

        var pagedItems = list.Skip(skipIndex).Take(takeCount).ToList();
        var parentNames = new Dictionary<Guid, string?>();

        var dtoList = pagedItems.Select(item =>
        {
            bool isPhoto = item.MediaType == MediaType.Photo;
            var mediaStreams = isPhoto ? Array.Empty<MediaStream>() : item.GetMediaStreams().ToArray();
            var videoStream = mediaStreams.FirstOrDefault(s => s.Type == MediaStreamType.Video);
            var audioStream = mediaStreams.FirstOrDefault(s => s.Type == MediaStreamType.Audio);
            bool hasSubs = !isPhoto && mediaStreams.Any(s => s.Type == MediaStreamType.Subtitle);

            double durationSeconds = !isPhoto && item.RunTimeTicks.HasValue
                ? TimeSpan.FromTicks(item.RunTimeTicks.Value).TotalSeconds
                : 0;

            int? width = item.Width != 0 ? item.Width : videoStream?.Width;
            int? height = item.Height != 0 ? item.Height : videoStream?.Height;
            string? aspectRatio = videoStream?.AspectRatio;

            return new ShortVideoDto
            {
                Id = item.Id,
                MediaType = isPhoto ? "Photo" : "Video",
                MediaSourceId = item.Id.ToString("N"),
                Name = item.Name,
                Overview = item.Overview,
                RunTimeTicks = isPhoto ? null : item.RunTimeTicks,
                DurationSeconds = durationSeconds,
                Width = width,
                Height = height,
                AspectRatio = aspectRatio,
                Container = item.Container,
                VideoCodec = videoStream?.Codec,
                AudioCodec = audioStream?.Codec,
                ParentId = item.ParentId,
                ParentName = ResolveParentName(item, parentNames),
                DateCreated = item.DateCreated,
                HasSubtitles = hasSubs
            };
        }).ToArray();

        return new ShortVideoFeedResult
        {
            TotalRecordCount = totalCount,
            StartIndex = skipIndex,
            Items = dtoList
        };
    }

    public ShortVideoListResult GetItems(
        User? user,
        Guid? folderId,
        bool? recursive,
        string? queryText,
        int? startIndex,
        int? limit,
        int? maxDurationMinutes,
        string? mediaFilter = null)
    {
        var opts = ResolveOptions(recursive, maxDurationMinutes, null);
        int takeCount = Math.Clamp(limit ?? 100, 1, 200);
        int skipIndex = Math.Max(startIndex ?? 0, 0);

        var (list, _) = BuildCandidateList(user, folderId, opts.Recursive, opts.DurationLimit, null, mediaFilter);

        IEnumerable<BaseItem> filtered = list;
        if (!string.IsNullOrWhiteSpace(queryText))
        {
            string q = queryText.Trim();
            filtered = filtered.Where(i =>
                !string.IsNullOrEmpty(i.Name) && i.Name.Contains(q, StringComparison.OrdinalIgnoreCase));
        }

        var matched = filtered.ToList();
        int totalCount = matched.Count;
        var parentNames = new Dictionary<Guid, string?>();

        var paged = matched.Skip(skipIndex).Take(takeCount).Select(item =>
        {
            bool isPhoto = item.MediaType == MediaType.Photo;
            double durationSeconds = !isPhoto && item.RunTimeTicks.HasValue
                ? TimeSpan.FromTicks(item.RunTimeTicks.Value).TotalSeconds
                : 0;

            return new ShortVideoSummaryDto
            {
                Id = item.Id,
                MediaType = isPhoto ? "Photo" : "Video",
                Name = item.Name,
                DurationSeconds = durationSeconds,
                ParentName = ResolveParentName(item, parentNames)
            };
        }).ToArray();

        return new ShortVideoListResult
        {
            TotalRecordCount = totalCount,
            StartIndex = skipIndex,
            Items = paged
        };
    }

    private sealed record ResolvedFeedOptions(bool Recursive, int DefaultLimit, int DurationLimit, bool Random);

    private static ResolvedFeedOptions ResolveOptions(bool? recursive, int? maxDurationMinutes, bool? random)
    {
        var config = Plugin.Instance?.Configuration ?? new ShortsConfiguration();
        return new ResolvedFeedOptions(
            recursive ?? config.Recursive,
            config.DefaultLimit,
            maxDurationMinutes ?? config.MaxDurationMinutes,
            random ?? config.EnableRandomFeedByDefault);
    }

    private string? ResolveParentName(BaseItem item, Dictionary<Guid, string?> cache)
    {
        if (item.ParentId == Guid.Empty)
        {
            return item.GetParent()?.Name;
        }

        if (!cache.TryGetValue(item.ParentId, out var name))
        {
            name = item.GetParent()?.Name ?? _libraryManager.GetItemById(item.ParentId)?.Name;
            cache[item.ParentId] = name;
        }

        return name;
    }

    private static MediaType[] ResolveMediaTypes(string? mediaFilter)
    {
        return (mediaFilter?.Trim().ToLowerInvariant()) switch
        {
            "photo" => new[] { MediaType.Photo },
            "all" => new[] { MediaType.Video, MediaType.Photo },
            _ => new[] { MediaType.Video }
        };
    }

    private (List<BaseItem> Items, Guid? EffectiveStartItemId) BuildCandidateList(
        User? user,
        Guid? folderId,
        bool isRecursive,
        int durationLimit,
        Guid? startItemId,
        string? mediaFilter)
    {
        Guid? effectiveStartItemId = (startItemId.HasValue && startItemId.Value != Guid.Empty) ? startItemId : null;

        var query = new InternalItemsQuery(user)
        {
            Recursive = isRecursive,
            IsFolder = false,
            MediaTypes = ResolveMediaTypes(mediaFilter)
        };

        if (folderId.HasValue && folderId.Value != Guid.Empty)
        {
            var targetItem = _libraryManager.GetItemById(folderId.Value);
            if (targetItem != null && !targetItem.IsFolder && targetItem.ParentId != Guid.Empty)
            {
                // Target is a single item; use its parent folder and anchor playback on it
                query.ParentId = targetItem.ParentId;
                effectiveStartItemId ??= targetItem.Id;
            }
            else
            {
                query.ParentId = folderId.Value;
            }
        }

        var rawItems = _libraryManager.GetItemList(query);

        IEnumerable<BaseItem> filtered = rawItems;
        if (durationLimit > 0)
        {
            long maxTicks = TimeSpan.FromMinutes(durationLimit).Ticks;
            filtered = filtered.Where(i =>
                i.MediaType == MediaType.Photo ||
                (effectiveStartItemId.HasValue && i.Id == effectiveStartItemId.Value) ||
                !i.RunTimeTicks.HasValue ||
                i.RunTimeTicks.Value <= maxTicks);
        }

        var ordered = filtered
            .OrderBy(i => i.SortName ?? i.Name, StringComparer.OrdinalIgnoreCase)
            .ThenBy(i => i.Id)
            .ToList();

        return (ordered, effectiveStartItemId);
    }

    private static void ShuffleItems(List<BaseItem> list, int? seed)
    {
        var rng = seed.HasValue ? new Random(seed.Value) : Random.Shared;
        for (int i = list.Count - 1; i > 0; i--)
        {
            int j = rng.Next(i + 1);
            (list[i], list[j]) = (list[j], list[i]);
        }
    }
}
