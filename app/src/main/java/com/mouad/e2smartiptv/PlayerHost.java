package com.mouad.e2smartiptv;

import android.content.Context;
import android.graphics.Color;
import android.os.Handler;
import android.os.Looper;
import android.view.View;
import android.view.ViewGroup;
import android.widget.FrameLayout;

import androidx.media3.common.C;
import androidx.media3.common.Format;
import androidx.media3.common.MediaItem;
import androidx.media3.common.PlaybackException;
import androidx.media3.common.PlaybackParameters;
import androidx.media3.common.Player;
import androidx.media3.common.TrackGroup;
import androidx.media3.common.TrackSelectionOverride;
import androidx.media3.common.TrackSelectionParameters;
import androidx.media3.common.Tracks;
import androidx.media3.common.VideoSize;
import androidx.media3.datasource.DefaultHttpDataSource;
import androidx.media3.exoplayer.DefaultRenderersFactory;
import androidx.media3.exoplayer.ExoPlayer;
import androidx.media3.exoplayer.Renderer;
import androidx.media3.exoplayer.mediacodec.MediaCodecInfo;
import androidx.media3.exoplayer.mediacodec.MediaCodecSelector;
import androidx.media3.exoplayer.mediacodec.MediaCodecUtil;
import androidx.media3.exoplayer.video.VideoRendererEventListener;
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory;
import androidx.media3.ui.AspectRatioFrameLayout;
import androidx.media3.ui.PlayerView;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.HashMap;
import java.util.List;
import java.util.Iterator;
import java.util.Map;

/** ExoPlayer (Media3) behind the WebView. Everything runs on the main thread. */
final class PlayerHost {
    interface Sink {
        void event(String json);
    }

    private final Context ctx;
    private final PlayerView view;
    private final Sink sink;
    private final Handler main = new Handler(Looper.getMainLooper());
    private ExoPlayer player;
    private boolean ticking;

    PlayerHost(Context ctx, FrameLayout root, Sink sink) {
        this.ctx = ctx;
        this.sink = sink;
        view = (PlayerView) android.view.LayoutInflater.from(ctx).inflate(R.layout.player_view, root, false);
        view.setUseController(false);
        view.setKeepContentOnPlayerReset(false);
        view.setShutterBackgroundColor(Color.BLACK);
        view.setVisibility(View.GONE);
        root.addView(view, 0);
    }

    private void emit(JSONObject o) {
        sink.event(o.toString());
    }

    private final Runnable tick = new Runnable() {
        @Override
        public void run() {
            if (player == null) { ticking = false; return; }
            try {
                JSONObject o = new JSONObject();
                o.put("ev", "pos");
                o.put("pos", Math.max(0, player.getCurrentPosition()));
                o.put("dur", player.getDuration() == C.TIME_UNSET ? 0 : player.getDuration());
                o.put("buf", player.getBufferedPosition());
                o.put("playing", player.isPlaying());
                o.put("live", player.isCurrentMediaItemLive() || player.getDuration() == C.TIME_UNSET);
                emit(o);
            } catch (Exception ignored) { }
            main.postDelayed(this, 500);
        }
    };

    private void ensurePlayer(String ua, JSONObject headers, boolean insecure) {
        release();
        DefaultHttpDataSource.Factory http = new DefaultHttpDataSource.Factory()
                .setAllowCrossProtocolRedirects(true)
                .setConnectTimeoutMs(15000)
                .setReadTimeoutMs(25000);
        if (ua != null && !ua.isEmpty()) http.setUserAgent(ua);
        if (headers != null) {
            Map<String, String> m = new HashMap<String, String>();
            Iterator<String> it = headers.keys();
            while (it.hasNext()) {
                String k = it.next();
                m.put(k, headers.optString(k));
            }
            http.setDefaultRequestProperties(m);
        }
        DefaultRenderersFactory rf = new SoftFirstFactory(ctx, softFirst);
        player = new ExoPlayer.Builder(ctx, rf)
                .setMediaSourceFactory(new DefaultMediaSourceFactory(http))
                .build();
        player.addListener(new Player.Listener() {
            @Override
            public void onPlaybackStateChanged(int state) {
                try {
                    JSONObject o = new JSONObject();
                    o.put("ev", "state");
                    o.put("state", state == Player.STATE_BUFFERING ? "buffering" : state == Player.STATE_READY ? "ready"
                            : state == Player.STATE_ENDED ? "ended" : "idle");
                    emit(o);
                } catch (Exception ignored) { }
            }

            @Override
            public void onIsPlayingChanged(boolean playing) {
                try {
                    JSONObject o = new JSONObject();
                    o.put("ev", "playing");
                    o.put("playing", playing);
                    emit(o);
                } catch (Exception ignored) { }
            }

            @Override
            public void onPlayerError(PlaybackException error) {
                int c = error.errorCode;
                boolean codec = c == PlaybackException.ERROR_CODE_DECODING_FAILED || c == PlaybackException.ERROR_CODE_DECODER_INIT_FAILED
                        || c == PlaybackException.ERROR_CODE_DECODING_FORMAT_EXCEEDS_CAPABILITIES
                        || String.valueOf(error.getMessage()).contains("MediaCodec");
                if (codec && !retried && lastReq != null) {
                    // the hardware decoder crashed (typical for 4K HEVC 10-bit): retry once with the software decoder first
                    retried = true; softFirst = true;
                    main.post(new Runnable() { public void run() { try { load(lastReq); } catch (Exception ignored) { } } });
                    return;
                }
                try {
                    JSONObject o = new JSONObject();
                    o.put("ev", "error");
                    o.put("code", error.getErrorCodeName());
                    o.put("msg", String.valueOf(error.getMessage()));
                    emit(o);
                } catch (Exception ignored) { }
            }

            @Override
            public void onTracksChanged(Tracks tracks) {
                try {
                    JSONObject o = new JSONObject();
                    o.put("ev", "tracks");
                    emit(o);
                } catch (Exception ignored) { }
            }

            @Override
            public void onVideoSizeChanged(VideoSize size) {
                try {
                    JSONObject o = new JSONObject();
                    o.put("ev", "video");
                    o.put("w", size.width);
                    o.put("h", size.height);
                    emit(o);
                } catch (Exception ignored) { }
            }
        });
        view.setPlayer(player);
    }

    private boolean softFirst, retried;
    private JSONObject lastReq;
    private String lastUrl = "";

    /** Video decoders: software ones first when the hardware decoder failed on this stream. */
    private static final class SoftFirstFactory extends DefaultRenderersFactory {
        private final boolean soft;
        SoftFirstFactory(Context c, boolean soft) { super(c); this.soft = soft; setEnableDecoderFallback(true); }

        @Override
        protected void buildVideoRenderers(Context context, int extMode, MediaCodecSelector sel, boolean fallback, Handler handler,
                                           VideoRendererEventListener listener, long joinMs, ArrayList<Renderer> out) {
            MediaCodecSelector use = sel;
            if (soft) {
                final MediaCodecSelector base = sel;
                use = new MediaCodecSelector() {
                    @Override
                    public List<MediaCodecInfo> getDecoderInfos(String mime, boolean secure, boolean tunneling) throws MediaCodecUtil.DecoderQueryException {
                        List<MediaCodecInfo> l = new ArrayList<MediaCodecInfo>(base.getDecoderInfos(mime, secure, tunneling));
                        Collections.sort(l, new Comparator<MediaCodecInfo>() {
                            public int compare(MediaCodecInfo a, MediaCodecInfo b) { return Boolean.compare(!a.softwareOnly, !b.softwareOnly); }
                        });
                        return l;
                    }
                };
            }
            super.buildVideoRenderers(context, extMode, use, fallback, handler, listener, joinMs, out);
        }
    }

    void load(JSONObject req) throws Exception {
        String url = req.getString("url");
        if (!url.equals(lastUrl)) { lastUrl = url; softFirst = false; retried = false; }
        lastReq = req;
        ensurePlayer(req.optString("ua", ""), req.optJSONObject("headers"), req.optBoolean("insecure", false));
        view.setVisibility(View.VISIBLE);
        player.setMediaItem(MediaItem.fromUri(url), Math.max(0L, req.optLong("startMs", 0)));
        player.setPlayWhenReady(true);
        player.prepare();
        if (!ticking) {
            ticking = true;
            main.postDelayed(tick, 500);
        }
    }

    /** Preview window (CSS pixels, converted with the screen density); w<=0 = full screen. */
    void setRect(float x, float y, float w, float h) {
        float d = ctx.getResources().getDisplayMetrics().density;
        FrameLayout.LayoutParams lp;
        if (w <= 0 || h <= 0) {
            lp = new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT);
        } else {
            lp = new FrameLayout.LayoutParams(Math.round(w * d), Math.round(h * d));
            lp.leftMargin = Math.round(x * d);
            lp.topMargin = Math.round(y * d);
        }
        view.setLayoutParams(lp);
    }

    void pause() { if (player != null) player.pause(); }

    void resume() { if (player != null) player.play(); }

    void seekTo(long ms) { if (player != null) player.seekTo(Math.max(0, ms)); }

    void seekRel(long ms) {
        if (player == null) return;
        long dur = player.getDuration();
        long t = player.getCurrentPosition() + ms;
        if (dur != C.TIME_UNSET) t = Math.min(t, Math.max(0, dur - 1000));
        player.seekTo(Math.max(0, t));
    }

    void stop() {
        release();
        view.setVisibility(View.GONE);
    }

    void release() {
        ticking = false;
        main.removeCallbacks(tick);
        if (player != null) {
            view.setPlayer(null);
            player.release();
            player = null;
        }
    }

    void setSpeed(float s) { if (player != null) player.setPlaybackParameters(new PlaybackParameters(s)); }

    void setAspect(String mode) {
        int m = AspectRatioFrameLayout.RESIZE_MODE_FIT;
        if ("fill".equals(mode)) m = AspectRatioFrameLayout.RESIZE_MODE_FILL;
        else if ("zoom".equals(mode)) m = AspectRatioFrameLayout.RESIZE_MODE_ZOOM;
        view.setResizeMode(m);
    }

    void setVolume(float v) { if (player != null) player.setVolume(Math.max(0f, Math.min(1f, v))); }

    boolean hasPlayer() { return player != null; }

    String info() {
        JSONObject o = new JSONObject();
        try {
            if (player != null) {
                Format v = player.getVideoFormat();
                if (v != null) {
                    o.put("w", v.width);
                    o.put("h", v.height);
                    o.put("fps", v.frameRate > 0 ? v.frameRate : 0);
                    o.put("vcodec", String.valueOf(v.sampleMimeType));
                    o.put("vcodecs", String.valueOf(v.codecs));
                    o.put("vbitrate", v.bitrate > 0 ? v.bitrate : v.averageBitrate);
                }
                Format a = player.getAudioFormat();
                if (a != null) {
                    o.put("acodec", String.valueOf(a.sampleMimeType));
                    o.put("channels", a.channelCount);
                    o.put("alang", String.valueOf(a.language));
                    o.put("abitrate", a.bitrate);
                }
            }
        } catch (Exception ignored) { }
        return o.toString();
    }

    String tracks() {
        JSONArray arr = new JSONArray();
        try {
            if (player != null) {
                Tracks tr = player.getCurrentTracks();
                for (int g = 0; g < tr.getGroups().size(); g++) {
                    Tracks.Group group = tr.getGroups().get(g);
                    int type = group.getType();
                    if (type != C.TRACK_TYPE_AUDIO && type != C.TRACK_TYPE_TEXT && type != C.TRACK_TYPE_VIDEO) continue;
                    for (int t = 0; t < group.length; t++) {
                        Format f = group.getTrackFormat(t);
                        JSONObject o = new JSONObject();
                        o.put("type", type == C.TRACK_TYPE_AUDIO ? "audio" : type == C.TRACK_TYPE_TEXT ? "text" : "video");
                        o.put("g", g);
                        o.put("t", t);
                        o.put("lang", f.language == null ? "" : f.language);
                        o.put("label", f.label == null ? "" : f.label);
                        o.put("mime", f.sampleMimeType == null ? "" : f.sampleMimeType);
                        o.put("channels", f.channelCount);
                        o.put("bitrate", f.bitrate);
                        o.put("w", f.width);
                        o.put("h", f.height);
                        o.put("selected", group.isTrackSelected(t));
                        o.put("supported", group.isTrackSupported(t));
                        arr.put(o);
                    }
                }
            }
        } catch (Exception ignored) { }
        return arr.toString();
    }

    /** type: audio | text; g/t index from tracks(); g < 0 disables the type. */
    void selectTrack(String type, int g, int t) {
        if (player == null) return;
        int ctype = "text".equals(type) ? C.TRACK_TYPE_TEXT : "video".equals(type) ? C.TRACK_TYPE_VIDEO : C.TRACK_TYPE_AUDIO;
        TrackSelectionParameters.Builder b = player.getTrackSelectionParameters().buildUpon();
        if (g < 0) {
            b.setTrackTypeDisabled(ctype, true);
        } else {
            Tracks tr = player.getCurrentTracks();
            if (g >= tr.getGroups().size()) return;
            TrackGroup group = tr.getGroups().get(g).getMediaTrackGroup();
            b.setTrackTypeDisabled(ctype, false);
            b.clearOverridesOfType(ctype);
            b.addOverride(new TrackSelectionOverride(group, t));
        }
        player.setTrackSelectionParameters(b.build());
    }
}
