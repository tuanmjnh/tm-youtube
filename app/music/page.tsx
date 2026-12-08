'use client';

import * as React from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import {
  FolderPlus,
  Link2,
  ListPlus,
  MoreHorizontal,
  Music,
  Play,
  Plus,
  Radio,
  Trash2,
  Upload,
} from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Artwork } from '@/components/shared/artwork';
import { EmptyState } from '@/components/shared/empty-state';
import { IconButton } from '@/components/shared/icon-button';
import { YouTubeMusicSearch } from '@/components/shared/youtube/youtube-music-search';
import { formatBytes, formatDuration, sanitizeFilename } from '@/lib/formatters';
import {
  addTrackToPlaylist,
  db,
  type PlaylistItemRecord,
  type PlaylistRecord,
  type TrackRecord,
} from '@/storage/db/mediaDb';
import { deleteOpfsFile, isOpfsSupported, openOpfsWritable } from '@/storage/opfs/opfsStorage';
import { audioPlaybackService } from '@/modules/music/playback/audioPlaybackService';
import { isYouTubeUrl } from '@/modules/youtube/policies/youtubePolicyGuard';
import { usePlayerStore } from '@/stores/player-store';
import { useT } from '@/stores/preferences-store';

export default function MusicPage() {
  return (
    <React.Suspense fallback={<div className="p-4 text-xs text-muted-foreground">Loading music...</div>}>
      <MusicPageInner />
    </React.Suspense>
  );
}

function MusicPageInner() {
  const { t } = useT();
  const searchParams = useSearchParams();
  const initialTab = searchParams.get('tab') === 'youtube' ? 'youtube' : 'library';
  const initialVideoId = searchParams.get('videoId') ?? undefined;
  const fileInputRef = React.useRef<HTMLInputElement>(null);
  const [tracks, setTracks] = React.useState<TrackRecord[]>([]);
  const [playlists, setPlaylists] = React.useState<PlaylistRecord[]>([]);
  const [playlistItems, setPlaylistItems] = React.useState<PlaylistItemRecord[]>([]);
  const [selectedPlaylistId, setSelectedPlaylistId] = React.useState<string | null>(null);
  const [search, setSearch] = React.useState('');
  const [tab, setTab] = React.useState<'library' | 'youtube'>(initialTab);
  const [urlModalOpen, setUrlModalOpen] = React.useState(false);
  const [playlistModalOpen, setPlaylistModalOpen] = React.useState(false);

  const [directUrl, setDirectUrl] = React.useState('');
  const [directTitle, setDirectTitle] = React.useState('');
  const [directArtist, setDirectArtist] = React.useState('');
  const [newPlaylistName, setNewPlaylistName] = React.useState('');

  const currentTrack = usePlayerStore((s) => s.currentTrack);
  const status = usePlayerStore((s) => s.status);

  const loadData = React.useCallback(async () => {
    const [allTracks, allPlaylists, allItems] = await Promise.all([
      db.tracks.orderBy('createdAt').reverse().toArray(),
      db.playlists.orderBy('updatedAt').reverse().toArray(),
      db.playlistItems.toArray(),
    ]);
    setTracks(allTracks);
    setPlaylists(allPlaylists);
    setPlaylistItems(allItems);
    usePlayerStore.getState().setTracksMap(allTracks);
  }, []);

  React.useEffect(() => {
    let active = true;
    Promise.all([
      db.tracks.orderBy('createdAt').reverse().toArray(),
      db.playlists.orderBy('updatedAt').reverse().toArray(),
      db.playlistItems.toArray(),
    ])
      .then(([allTracks, allPlaylists, allItems]) => {
        if (!active) return;
        setTracks(allTracks);
        setPlaylists(allPlaylists);
        setPlaylistItems(allItems);
        usePlayerStore.getState().setTracksMap(allTracks);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  const handleImportFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    let importedCount = 0;

    for (const file of Array.from(files)) {
      const id = `trk_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      const cleanName = sanitizeFilename(file.name.replace(/\.[^.]+$/, ''), 'Audio Track');
      let opfsKey: string | undefined;
      let sourceType: TrackRecord['sourceType'] = 'local-file';

      if (isOpfsSupported()) {
        try {
          opfsKey = `${id}_${sanitizeFilename(file.name, 'audio.mp3')}`;
          const writable = await openOpfsWritable(opfsKey);
          await file.stream().pipeTo(writable);
          sourceType = 'opfs-file';
        } catch {
          opfsKey = undefined;
          audioPlaybackService.registerLocalFile(id, file);
        }
      } else {
        audioPlaybackService.registerLocalFile(id, file);
      }

      const record: TrackRecord = {
        id,
        title: cleanName,
        artist: 'Local File',
        mimeType: file.type || 'audio/mpeg',
        sourceType,
        sourceProviderId: 'local-import',
        opfsKey,
        fileSizeBytes: file.size,
        rights: 'user-owned',
        createdAt: Date.now(),
      };
      await db.tracks.put(record);
      importedCount++;
    }

    toast.success(`Imported ${importedCount} audio ${importedCount === 1 ? 'file' : 'files'}`);
    await loadData();
  };

  const handleAddDirectAudio = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = directUrl.trim();
    if (!trimmed) return;

    if (isYouTubeUrl(trimmed)) {
      toast.error('YouTube URLs cannot be added to Music. Open them in the YouTube viewer.');
      return;
    }

    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
        toast.error('Only http(s) URLs are supported.');
        return;
      }
      const id = `trk_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      const fallbackTitle = decodeURIComponent(
        parsed.pathname.split('/').pop() || parsed.hostname
      ).replace(/\.[^.]+$/, '');

      await db.tracks.put({
        id,
        title: directTitle.trim() || sanitizeFilename(fallbackTitle, 'Audio Stream'),
        artist: directArtist.trim() || parsed.hostname,
        sourceType: 'direct-audio',
        sourceProviderId: 'direct-http',
        url: parsed.toString(),
        rights: 'publisher-provided',
        createdAt: Date.now(),
      });

      setDirectUrl('');
      setDirectTitle('');
      setDirectArtist('');
      setUrlModalOpen(false);
      toast.success('Added direct audio source to Music');
      await loadData();
    } catch {
      toast.error('Please enter a valid audio URL');
    }
  };

  const handleCreatePlaylist = async (e: React.FormEvent) => {
    e.preventDefault();
    const name = newPlaylistName.trim();
    if (!name) return;
    const now = Date.now();
    await db.playlists.put({
      id: `pl_${now}`,
      name,
      createdAt: now,
      updatedAt: now,
    });
    setNewPlaylistName('');
    setPlaylistModalOpen(false);
    toast.success(`Created playlist "${name}"`);
    await loadData();
  };

  const handleAddTrackToPlaylist = async (playlistId: string, trackId: string) => {
    await addTrackToPlaylist(playlistId, trackId);
    toast.success('Added to playlist');
    await loadData();
  };

  const handleRemoveFromPlaylist = async (playlistId: string, trackId: string) => {
    await db.playlistItems
      .where('playlistId')
      .equals(playlistId)
      .filter((item) => item.trackId === trackId)
      .delete();
    toast.success(t.music.removeFromPlaylist);
    await loadData();
  };

  const handleDeletePlaylist = async (pl: PlaylistRecord) => {
    await db.playlistItems.where('playlistId').equals(pl.id).delete();
    await db.playlists.delete(pl.id);
    if (selectedPlaylistId === pl.id) {
      setSelectedPlaylistId(null);
    }
    toast.success(`Deleted playlist "${pl.name}"`);
    await loadData();
  };

  const handleDeleteTrack = async (track: TrackRecord) => {
    audioPlaybackService.stopIfCurrentTrack(track.id);
    await db.playlistItems.where('trackId').equals(track.id).delete();
    if (track.opfsKey && track.sourceProviderId === 'local-import') {
      await deleteOpfsFile(track.opfsKey);
    }
    await db.tracks.delete(track.id);
    toast.success(`Removed "${track.title}"`);
    await loadData();
  };

  const selectedPlaylist = playlists.find((p) => p.id === selectedPlaylistId) ?? null;

  const baseTracks = React.useMemo(() => {
    if (!selectedPlaylistId) return tracks;
    const trackMap = new Map(tracks.map((trk) => [trk.id, trk]));
    return playlistItems
      .filter((item) => item.playlistId === selectedPlaylistId)
      .sort((a, b) => a.position - b.position)
      .map((item) => trackMap.get(item.trackId))
      .filter((trk): trk is TrackRecord => Boolean(trk));
  }, [tracks, playlistItems, selectedPlaylistId]);

  const filteredTracks = baseTracks.filter(
    (trk) =>
      trk.title.toLowerCase().includes(search.toLowerCase()) ||
      (trk.artist ?? '').toLowerCase().includes(search.toLowerCase())
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
        <div>
          <h1 className="text-xl md:text-2xl font-semibold tracking-tight text-foreground">
            {t.music.title}
          </h1>
          <p className="mt-0.5 text-xs md:text-[13px] text-muted-foreground">
            {t.music.subtitle}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {tab === 'library' && (
            <>
              <input
                ref={fileInputRef}
            type="file"
            accept="audio/*"
            multiple
            className="hidden"
            onChange={(e) => void handleImportFiles(e.target.files)}
          />
          <Button size="sm" onClick={() => fileInputRef.current?.click()}>
            <Upload className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{t.music.importAudio}</span>
          </Button>
          <Button size="sm" variant="outline" onClick={() => setUrlModalOpen(true)}>
            <Link2 className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{t.music.addUrl}</span>
          </Button>
          <Button size="sm" variant="outline" asChild>
            <Link href="/music/podcasts">
              <Radio className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{t.music.podcasts}</span>
            </Link>
          </Button>
          <Button size="sm" variant="outline" onClick={() => setPlaylistModalOpen(true)}>
            <FolderPlus className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{t.music.newPlaylist}</span>
          </Button>
            </>
          )}
        </div>
      </div>

      <Tabs
        value={tab}
        onValueChange={(value) => {
          const next = value as 'library' | 'youtube';
          setTab(next);
          // Audio saved from the YouTube tab lands in the library while it is unmounted.
          if (next === 'library') void loadData();
        }}
      >
        <TabsList>
          <TabsTrigger value="library">{t.music.tabLibrary}</TabsTrigger>
          <TabsTrigger value="youtube">{t.music.tabYoutube}</TabsTrigger>
        </TabsList>
      </Tabs>

      {tab === 'youtube' ? (
        <YouTubeMusicSearch initialVideoId={initialVideoId} />
      ) : (
        <>

      {/* Playlists Row */}
      {playlists.length > 0 && (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {playlists.map((pl) => {
            const count = playlistItems.filter((item) => item.playlistId === pl.id).length;
            const isSelected = selectedPlaylistId === pl.id;
            return (
              <Card
                key={pl.id}
                className={`transition-colors ${
                  isSelected ? 'border-primary bg-primary/8' : 'hover:border-foreground/25'
                }`}
              >
                <CardHeader className="p-3 flex flex-row items-center justify-between gap-2 space-y-0">
                  <button
                    type="button"
                    onClick={() => setSelectedPlaylistId(isSelected ? null : pl.id)}
                    className="min-w-0 flex-1 text-left cursor-pointer"
                  >
                    <CardTitle className="truncate">{pl.name}</CardTitle>
                    <CardDescription>
                      {count} {count === 1 ? 'track' : 'tracks'}
                    </CardDescription>
                  </button>
                  <IconButton
                    icon={Trash2}
                    label={`${t.music.deletePlaylist} ${pl.name}`}
                    size="icon-sm"
                    onClick={() => void handleDeletePlaylist(pl)}
                  />
                </CardHeader>
              </Card>
            );
          })}
        </div>
      )}

      {/* Search & Track List */}
      <Card>
        <CardHeader className="pb-3">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <CardTitle>
                  {selectedPlaylist ? selectedPlaylist.name : t.music.tracksHeading} ({filteredTracks.length})
                </CardTitle>
                {selectedPlaylist && (
                  <>
                    <Button
                      size="xs"
                      variant="outline"
                      onClick={() => setSelectedPlaylistId(null)}
                    >
                      {t.music.allTracks}
                    </Button>
                    {filteredTracks.length > 0 && (
                      <Button
                        size="xs"
                        onClick={() =>
                          void audioPlaybackService.playTrack(filteredTracks[0], filteredTracks)
                        }
                      >
                        <Play className="h-3 w-3" aria-hidden="true" />
                        <span>{t.music.playPlaylist}</span>
                      </Button>
                    )}
                  </>
                )}
              </div>
              <CardDescription>{t.music.tracksDesc}</CardDescription>
            </div>
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t.music.filterPlaceholder}
              aria-label={t.music.filterPlaceholder}
              className="sm:w-60"
            />
          </div>
        </CardHeader>
        <CardContent>
          {filteredTracks.length === 0 ? (
            <EmptyState
              icon={Music}
              title={selectedPlaylist ? t.music.playlistEmpty : t.music.emptyTitle}
              description={t.music.emptyDesc}
              action={
                <>
                  <Button size="sm" onClick={() => fileInputRef.current?.click()}>
                    <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{t.music.importFiles}</span>
                  </Button>
                  <Button size="sm" variant="outline" asChild>
                    <Link href="/music/podcasts">{t.music.explorePodcasts}</Link>
                  </Button>
                </>
              }
            />
          ) : (
            <div className="divide-y divide-border">
              {filteredTracks.map((track) => {
                const isActive = currentTrack?.id === track.id;
                return (
                  <div
                    key={track.id}
                    className={`flex items-center justify-between gap-3 py-2.5 px-2 rounded-[6px] ${
                      isActive ? 'bg-primary/8' : 'hover:bg-accent/40'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => void audioPlaybackService.playTrack(track, filteredTracks)}
                      className="flex min-w-0 flex-1 items-center gap-3 text-left cursor-pointer"
                    >
                      <Artwork
                        src={track.artworkUrl}
                        alt={track.title}
                        kind={track.sourceType === 'podcast' ? 'podcast' : 'audio'}
                        size="xs"
                      />
                      <div className="min-w-0 flex-1">
                        <p className={`truncate text-[13px] font-medium ${isActive ? 'text-primary' : 'text-foreground'}`}>
                          {track.title}
                        </p>
                        <p className="truncate text-[11px] text-muted-foreground">
                          {track.artist || 'Local Audio'} · {track.sourceType}
                          {track.fileSizeBytes ? ` · ${formatBytes(track.fileSizeBytes)}` : ''}
                        </p>
                      </div>
                    </button>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {track.durationSeconds && (
                        <span className="hidden sm:inline font-mono text-xs tabular-nums text-muted-foreground mr-1">
                          {formatDuration(track.durationSeconds)}
                        </span>
                      )}
                      <Button
                        size="xs"
                        variant={isActive && status === 'playing' ? 'secondary' : 'outline'}
                        onClick={() =>
                          isActive
                            ? void audioPlaybackService.togglePlayPause()
                            : void audioPlaybackService.playTrack(track, filteredTracks)
                        }
                      >
                        <Play className="h-3 w-3" aria-hidden="true" />
                        <span>{isActive && status === 'playing' ? t.music.pause : t.music.play}</span>
                      </Button>

                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <IconButton
                            icon={MoreHorizontal}
                            label={`Actions for ${track.title}`}
                            size="icon-sm"
                          />
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuItem
                            onClick={() => {
                              audioPlaybackService.addToQueue(track, true);
                              toast.success('Will play next');
                            }}
                          >
                            <ListPlus className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>{t.music.playNext}</span>
                          </DropdownMenuItem>
                          <DropdownMenuItem
                            onClick={() => {
                              audioPlaybackService.addToQueue(track, false);
                              toast.success('Added to queue');
                            }}
                          >
                            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>{t.music.addToQueue}</span>
                          </DropdownMenuItem>
                          {playlists.length > 0 && (
                            <>
                              <DropdownMenuSeparator />
                              {playlists.map((pl) => (
                                <DropdownMenuItem
                                  key={pl.id}
                                  onClick={() => void handleAddTrackToPlaylist(pl.id, track.id)}
                                >
                                  <FolderPlus className="h-3.5 w-3.5" aria-hidden="true" />
                                  <span>+ {pl.name}</span>
                                </DropdownMenuItem>
                              ))}
                            </>
                          )}
                          <DropdownMenuSeparator />
                          {selectedPlaylist && (
                            <DropdownMenuItem
                              onClick={() => void handleRemoveFromPlaylist(selectedPlaylist.id, track.id)}
                            >
                              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>{t.music.removeFromPlaylist}</span>
                            </DropdownMenuItem>
                          )}
                          <DropdownMenuItem
                            destructive
                            onClick={() => void handleDeleteTrack(track)}
                          >
                            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>{t.music.removeFromLibrary}</span>
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>
        </>
      )}

      {/* Add Direct Audio URL Modal */}
      <Dialog open={urlModalOpen} onOpenChange={setUrlModalOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Add Permitted Audio URL</DialogTitle>
            <DialogDescription>
              Direct MP3/M4A/OGG/AAC URLs where CORS or media playback is permitted. YouTube links are blocked.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleAddDirectAudio} className="mt-3 space-y-3">
            <div className="space-y-1">
              <label className="text-xs font-medium" htmlFor="direct-audio-url">
                Audio URL
              </label>
              <Input
                id="direct-audio-url"
                value={directUrl}
                onChange={(e) => setDirectUrl(e.target.value)}
                placeholder="https://example.com/audio/episode.mp3"
                required
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium" htmlFor="direct-audio-title">
                Title (optional)
              </label>
              <Input
                id="direct-audio-title"
                value={directTitle}
                onChange={(e) => setDirectTitle(e.target.value)}
                placeholder="Track title"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium" htmlFor="direct-audio-artist">
                Artist / Publisher (optional)
              </label>
              <Input
                id="direct-audio-artist"
                value={directArtist}
                onChange={(e) => setDirectArtist(e.target.value)}
                placeholder="Artist or publisher"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => setUrlModalOpen(false)}>
                Cancel
              </Button>
              <Button type="submit">Add to Music</Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* New Playlist Modal */}
      <Dialog open={playlistModalOpen} onOpenChange={setPlaylistModalOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Create Playlist</DialogTitle>
            <DialogDescription>Organize local tracks and podcast episodes.</DialogDescription>
          </DialogHeader>
          <form onSubmit={handleCreatePlaylist} className="mt-3 space-y-3">
            <Input
              value={newPlaylistName}
              onChange={(e) => setNewPlaylistName(e.target.value)}
              placeholder="Playlist name"
              required
            />
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setPlaylistModalOpen(false)}>
                Cancel
              </Button>
              <Button type="submit">Create</Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
