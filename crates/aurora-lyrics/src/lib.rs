use aurora_core::{
    build_track_key, normalize_text, LyricsDocument, LyricsLine, LyricsSyncKind, LyricsWord,
    TrackIdentity,
};
use serde::Deserialize;
use std::collections::HashSet;
use std::time::Duration;
use thiserror::Error;

#[derive(Debug, Error)]
pub enum LyricsError {
    #[error("network request failed: {0}")]
    Network(String),
    #[error("unexpected lyrics response: {0}")]
    Parse(String),
}

/// Cleans YouTube/browser/player title suffixes before conservative lyrics lookup.
pub fn clean_lookup_title(raw: &str) -> String {
    let mut s = raw.trim().to_string();

    for suffix in [
        " - youtube music",
        " - youtube",
        " | youtube",
        " • spotify",
        " - spotify",
        " | vevo",
        " - vevo",
        " (official audio)",
        " (official video)",
        " (official music video)",
        " (official lyric video)",
        " (lyric video)",
        " (lyrics)",
        " (audio)",
        " (visualizer)",
        " (official visualizer)",
        " (acoustic)",
        " (acoustic session)",
        " (live session)",
        " [official audio]",
        " [official video]",
        " [official music video]",
        " [lyrics]",
        " [lyric video]",
    ] {
        let lower = s.to_ascii_lowercase();
        if let Some(pos) = lower.find(suffix) {
            s.replace_range(pos..pos + suffix.len(), "");
        }
    }

    // Remove trailing parenthetical/bracket remaster/video noise.
    for tag in ["remaster", "official", "lyric", "visualizer", "hd", "4k", "vevo"] {
        loop {
            let lower = s.to_ascii_lowercase();
            let mut stripped = false;
            if let (Some(open), Some(close)) = (lower.rfind('('), lower.rfind(')')) {
                if close > open && close + 1 == lower.len() && lower[open..close].contains(tag) {
                    s.truncate(open);
                    s = s.trim().to_string();
                    stripped = true;
                }
            }
            if !stripped {
                if let (Some(open), Some(close)) = (lower.rfind('['), lower.rfind(']')) {
                    if close > open && close + 1 == lower.len() && lower[open..close].contains(tag)
                    {
                        s.truncate(open);
                        s = s.trim().to_string();
                        stripped = true;
                    }
                }
            }
            if !stripped {
                break;
            }
        }
    }

    s.trim().to_string()
}

pub fn clean_lookup_artist(raw: &str) -> String {
    let mut s = raw.trim().to_string();
    for suffix in [" - Topic", " - topic", "VEVO", " Official", "Music"] {
        if s.ends_with(suffix) && s.len() > suffix.len() {
            s.truncate(s.len() - suffix.len());
        }
    }
    s.trim().to_string()
}

fn decode_base64_bytes(input: &str) -> Option<Vec<u8>> {
    fn val(b: u8) -> Option<u8> {
        match b {
            b'A'..=b'Z' => Some(b - b'A'),
            b'a'..=b'z' => Some(b - b'a' + 26),
            b'0'..=b'9' => Some(b - b'0' + 52),
            b'+' => Some(62),
            b'/' => Some(63),
            _ => None,
        }
    }
    let clean: Vec<u8> = input
        .bytes()
        .filter(|b| !b.is_ascii_whitespace())
        .collect();
    if clean.is_empty() || clean.len() % 4 != 0 {
        return None;
    }
    let mut out = Vec::with_capacity((clean.len() / 4) * 3);
    for chunk in clean.chunks_exact(4) {
        let a = val(chunk[0])?;
        let b = val(chunk[1])?;
        out.push((a << 2) | (b >> 4));
        if chunk[2] != b'=' {
            let c = val(chunk[2])?;
            out.push((b << 4) | (c >> 2));
            if chunk[3] != b'=' {
                let d = val(chunk[3])?;
                out.push((c << 6) | d);
            }
        }
    }
    Some(out)
}

fn parse_timestamp_ms(tag: &str) -> Option<u64> {
    let trimmed = tag.trim();
    let (min_part, sec_part) = trimmed.split_once(':')?;
    let minutes: u64 = min_part.parse().ok()?;
    let (secs_str, frac_str) = match sec_part.split_once('.') {
        Some((s, f)) => (s, Some(f)),
        None => match sec_part.split_once(':') {
            Some((s, f)) => (s, Some(f)),
            None => (sec_part, None),
        },
    };
    let secs: u64 = secs_str.parse().ok()?;
    let frac_ms: u64 = match frac_str {
        None => 0,
        Some(f) if f.len() == 1 => f.parse::<u64>().ok()? * 100,
        Some(f) if f.len() == 2 => f.parse::<u64>().ok()? * 10,
        Some(f) => f[..3.min(f.len())].parse::<u64>().ok()?,
    };
    Some(minutes * 60_000 + secs * 1_000 + frac_ms)
}

fn parse_enhanced_words(line_body: &str) -> Option<Vec<LyricsWord>> {
    let mut words = Vec::new();
    let mut cursor = 0usize;
    let bytes = line_body.as_bytes();
    let mut found_tag = false;
    let mut current_start: Option<u64> = None;

    while cursor < bytes.len() {
        if bytes[cursor] == b'<' {
            if let Some(rel_end) = line_body[cursor + 1..].find('>') {
                let tag = &line_body[cursor + 1..cursor + 1 + rel_end];
                if let Some(ts) = parse_timestamp_ms(tag) {
                    found_tag = true;
                    if let Some(last) = words.last_mut() {
                        let w: &mut LyricsWord = last;
                        if w.end_ms.is_none() {
                            w.end_ms = Some(ts);
                        }
                    }
                    current_start = Some(ts);
                    cursor += rel_end + 2;
                    continue;
                }
            }
        }

        let next_tag = line_body[cursor..]
            .find('<')
            .map(|o| cursor + o)
            .unwrap_or(bytes.len());
        let segment = line_body[cursor..next_tag].trim();
        if !segment.is_empty() {
            for token in segment.split_whitespace() {
                words.push(LyricsWord {
                    text: token.to_string(),
                    start_ms: current_start,
                    end_ms: None,
                });
            }
        }
        cursor = next_tag;
    }

    if found_tag && !words.is_empty() {
        Some(words)
    } else {
        None
    }
}

fn is_metadata_credit_line(text: &str) -> bool {
    let lower = text.trim().to_ascii_lowercase();
    lower.is_empty()
        || lower.starts_with("作词")
        || lower.starts_with("作曲")
        || lower.starts_with("编曲")
        || lower.starts_with("制作人")
        || lower.starts_with("混音")
        || lower.starts_with("母带")
        || lower.starts_with("by:")
        || lower.starts_with("lyricist:")
        || lower.starts_with("composer:")
        || lower.starts_with("producer:")
}

pub fn parse_lrc(
    track_key: &str,
    raw_lrc: &str,
    provider: &str,
    attribution: Option<String>,
    retrieved_at_ms: u64,
) -> LyricsDocument {
    let mut global_offset_ms: i64 = 0;
    let mut parsed_entries: Vec<(u64, String, Option<Vec<LyricsWord>>)> = Vec::new();

    for raw_line in raw_lrc.lines() {
        let line = raw_line.trim();
        if line.is_empty() {
            continue;
        }

        if let Some(inner) = line.strip_prefix("[offset:").and_then(|r| r.strip_suffix(']')) {
            if let Ok(off) = inner.trim().parse::<i64>() {
                global_offset_ms = off;
            }
            continue;
        }

        let mut rest = line;
        let mut line_timestamps = Vec::new();
        while let Some(after_open) = rest.strip_prefix('[') {
            if let Some((tag, remainder)) = after_open.split_once(']') {
                if let Some(ts) = parse_timestamp_ms(tag) {
                    line_timestamps.push(ts);
                    rest = remainder;
                    continue;
                }
            }
            break;
        }

        if line_timestamps.is_empty() {
            continue;
        }

        let clean_body = rest.trim();
        if is_metadata_credit_line(clean_body) {
            continue;
        }

        let enhanced_words = parse_enhanced_words(clean_body);
        let display_text = if let Some(ref ew) = enhanced_words {
            ew.iter()
                .map(|w| w.text.as_str())
                .collect::<Vec<_>>()
                .join(" ")
        } else {
            clean_body.to_string()
        };

        for ts in line_timestamps {
            parsed_entries.push((ts, display_text.clone(), enhanced_words.clone()));
        }
    }

    let mut adjusted: Vec<(u64, String, Option<Vec<LyricsWord>>)> = parsed_entries
        .into_iter()
        .map(|(ts, txt, words)| {
            // LRC [offset:+N] shifts lyrics earlier by N ms; negative shifts later.
            let shifted = if global_offset_ms >= 0 {
                ts.saturating_sub(global_offset_ms as u64)
            } else {
                ts.saturating_add(global_offset_ms.unsigned_abs())
            };
            (shifted, txt, words)
        })
        .collect();

    adjusted.sort_by_key(|(ts, _, _)| *ts);

    let has_word_sync = adjusted.iter().any(|(_, _, words)| words.is_some());
    let mut lines: Vec<LyricsLine> = Vec::with_capacity(adjusted.len());
    for (idx, (start_ms, text, words)) in adjusted.iter().enumerate() {
        let word_tokens: Vec<&str> = text.split_whitespace().collect();
        // Cap phrase end_ms to natural vocal duration so instrumental breaks never stretch one word for 20s
        let natural_span = ((word_tokens.len().max(2) as u64) * 520).clamp(2200, 8200);
        let next_ts = adjusted.get(idx + 1).map(|(t, _, _)| *t);
        let end_ms = match next_ts {
            Some(nt) if nt > *start_ms => Some(nt.min(start_ms + natural_span)),
            _ => Some(start_ms + natural_span),
        };
        let words_vec = words.clone().unwrap_or_else(|| {
            word_tokens
                .iter()
                .map(|w| LyricsWord {
                    text: (*w).to_string(),
                    start_ms: None,
                    end_ms: None,
                })
                .collect()
        });
        lines.push(LyricsLine {
            id: format!("lrc-{idx}"),
            start_ms: Some(*start_ms),
            end_ms,
            text: text.clone(),
            words: words_vec,
        });
    }

    LyricsDocument {
        track_key: track_key.to_string(),
        language: None,
        kind: if has_word_sync {
            LyricsSyncKind::WordSynced
        } else if !lines.is_empty() {
            LyricsSyncKind::LineSynced
        } else {
            LyricsSyncKind::Unavailable
        },
        lines,
        plain_paragraphs: Vec::new(),
        provider: provider.to_string(),
        attribution,
        retrieved_at_ms,
        confidence: if !adjusted.is_empty() { 1.0 } else { 0.0 },
    }
}

pub fn parse_plain_lyrics(
    track_key: &str,
    raw_plain: &str,
    provider: &str,
    attribution: Option<String>,
    retrieved_at_ms: u64,
) -> LyricsDocument {
    let paragraphs: Vec<String> = raw_plain
        .lines()
        .map(str::trim)
        .filter(|l| !l.is_empty())
        .map(ToString::to_string)
        .collect();

    let kind = if paragraphs.is_empty() {
        LyricsSyncKind::Unavailable
    } else {
        LyricsSyncKind::Plain
    };

    LyricsDocument {
        track_key: track_key.to_string(),
        language: None,
        kind,
        lines: Vec::new(),
        plain_paragraphs: paragraphs,
        provider: provider.to_string(),
        attribution,
        retrieved_at_ms,
        confidence: if kind == LyricsSyncKind::Plain { 0.8 } else { 0.0 },
    }
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct LrclibResponse {
    track_name: Option<String>,
    artist_name: Option<String>,
    duration: Option<f64>,
    plain_lyrics: Option<String>,
    synced_lyrics: Option<String>,
    instrumental: Option<bool>,
}

#[derive(Debug, Deserialize)]
struct NeteaseSearchResp {
    result: Option<NeteaseSearchResult>,
}

#[derive(Debug, Deserialize)]
struct NeteaseSearchResult {
    songs: Option<Vec<NeteaseSong>>,
}

#[derive(Debug, Deserialize)]
struct NeteaseSong {
    id: u64,
    name: String,
    #[serde(default)]
    artists: Vec<NeteaseArtist>,
    #[serde(default)]
    ar: Vec<NeteaseArtist>,
    #[serde(default)]
    dt: Option<u64>,
    #[serde(default)]
    duration: Option<u64>,
}

#[derive(Debug, Deserialize)]
struct NeteaseArtist {
    name: String,
}

#[derive(Debug, Deserialize)]
struct NeteaseLyricResp {
    lrc: Option<NeteaseLrcBody>,
}

#[derive(Debug, Deserialize)]
struct NeteaseLrcBody {
    lyric: Option<String>,
}

#[derive(Debug, Deserialize)]
struct KugouSearchResp {
    candidates: Option<Vec<KugouCandidate>>,
}

#[derive(Debug, Deserialize)]
struct KugouCandidate {
    id: String,
    accesskey: String,
    song: Option<String>,
    singer: Option<String>,
    duration: Option<u64>,
}

#[derive(Debug, Deserialize)]
struct KugouDownloadResp {
    content: Option<String>,
}

pub struct LrclibProvider {
    client: reqwest::Client,
    base_url: String,
}

struct ScoredDoc {
    score: i32,
    doc: LyricsDocument,
}

impl LrclibProvider {
    pub fn new() -> Result<Self, LyricsError> {
        static SHARED_CLIENT: std::sync::OnceLock<Result<reqwest::Client, String>> =
            std::sync::OnceLock::new();
        let client_res = SHARED_CLIENT.get_or_init(|| {
            reqwest::Client::builder()
                .timeout(Duration::from_secs(7))
                .user_agent("Aurora/1.0.0 (https://github.com/aurora-companion/aurora)")
                .build()
                .map_err(|e| e.to_string())
        });
        let client = client_res
            .as_ref()
            .cloned()
            .map_err(|e| LyricsError::Network(e.clone()))?;
        Ok(Self {
            client,
            base_url: "https://lrclib.net".to_string(),
        })
    }

    pub fn split_artist_title_from_browser_title(raw_title: &str) -> Option<(String, String)> {
        let cleaned = clean_lookup_title(raw_title);
        for sep in [" - ", " — ", " – ", " | "] {
            if let Some((left, right)) = cleaned.split_once(sep) {
                let l = left.trim().to_string();
                let r = right.trim().to_string();
                if !l.is_empty() && !r.is_empty() {
                    return Some((l, r));
                }
            }
        }
        None
    }

    fn strip_featuring(input: &str) -> String {
        let mut s = input.to_string();
        for marker in ["(feat.", "(ft.", "[feat.", "[ft.", " feat. ", " ft. "] {
            if let Some(idx) = s.to_ascii_lowercase().find(marker) {
                s = s[..idx].to_string();
            }
        }
        s.split([',', '&', '×', '/'])
            .next()
            .unwrap_or(&s)
            .trim()
            .to_string()
    }

    fn meaningful_tokens(norm: &str) -> HashSet<String> {
        norm.split_whitespace()
            .filter(|w| !w.is_empty())
            .map(ToString::to_string)
            .collect()
    }

    pub fn titles_match(norm_resp: &str, norm_req: &str) -> bool {
        if norm_resp.is_empty() || norm_req.is_empty() {
            return false;
        }
        if norm_resp == norm_req {
            return true;
        }
        let resp_words = Self::meaningful_tokens(norm_resp);
        let req_words = Self::meaningful_tokens(norm_req);
        if resp_words.is_empty() || req_words.is_empty() {
            return false;
        }
        // Reject tiny 1-word partial matches against long multi-word requests unless equal
        if resp_words.len() == 1 && req_words.len() > 2 {
            return false;
        }
        let common = resp_words.intersection(&req_words).count();
        let union = resp_words.union(&req_words).count().max(1);
        let jaccard_pct = (common * 100) / union;
        (norm_resp.contains(norm_req) || norm_req.contains(norm_resp)) && jaccard_pct >= 45
            || jaccard_pct >= 60
    }

    fn artists_match(resp_artist: &str, expected_artist: &str) -> Option<i32> {
        let norm_resp = normalize_text(&Self::strip_featuring(&clean_lookup_artist(resp_artist)));
        let norm_exp =
            normalize_text(&Self::strip_featuring(&clean_lookup_artist(expected_artist)));
        if norm_exp.is_empty() {
            return Some(10);
        }
        if norm_resp.is_empty() {
            return None;
        }
        if norm_resp == norm_exp {
            return Some(50);
        }
        if norm_resp.contains(&norm_exp) || norm_exp.contains(&norm_resp) {
            return Some(35);
        }
        let r_tok = Self::meaningful_tokens(&norm_resp);
        let e_tok = Self::meaningful_tokens(&norm_exp);
        let overlap = r_tok.intersection(&e_tok).count();
        if overlap > 0 {
            Some(22)
        } else {
            None
        }
    }

    fn score_metadata(
        expected_title: &str,
        expected_artist: &str,
        expected_duration_ms: Option<u64>,
        cand_title: Option<&str>,
        cand_artist: Option<&str>,
        cand_duration_ms: Option<u64>,
        strict_artist: bool,
    ) -> Option<i32> {
        let mut score = 0i32;

        // 1. Duration check (hard reject > 45s mismatch when both valid)
        if let (Some(exp_d), Some(act_d)) = (expected_duration_ms, cand_duration_ms) {
            if exp_d > 0 && act_d > 0 {
                let diff = exp_d.abs_diff(act_d);
                if diff > 45_000 {
                    return None;
                }
                if diff <= 3_500 {
                    score += 30;
                } else if diff <= 12_000 {
                    score += 18;
                } else if diff <= 25_000 {
                    score += 6;
                } else {
                    score -= 10;
                }
            }
        }

        // 2. Title similarity
        let norm_req_t = normalize_text(expected_title);
        let norm_cand_t = cand_title.map(normalize_text).unwrap_or_default();
        if !Self::titles_match(&norm_cand_t, &norm_req_t) {
            return None;
        }
        if norm_cand_t == norm_req_t {
            score += 60;
        } else {
            score += 32;
        }

        // 3. Artist match (critical to never play a wrong song!)
        if !expected_artist.trim().is_empty() {
            match cand_artist.and_then(|ca| Self::artists_match(ca, expected_artist)) {
                Some(pts) => score += pts,
                None => {
                    // Reject unverified artist unless caller explicitly allows multi-word exact title fallback
                    if strict_artist || norm_req_t.split_whitespace().count() < 2 {
                        return None;
                    }
                    score -= 18;
                }
            }
        }

        Some(score)
    }

    fn evaluate_lrclib_candidate(
        identity: &TrackIdentity,
        title: &str,
        artist: &str,
        track_key: &str,
        payload: LrclibResponse,
        strict_artist: bool,
        retrieved_at_ms: u64,
    ) -> Option<ScoredDoc> {
        let dur_ms = payload.duration.map(|s| (s * 1000.0).round() as u64);
        let meta_score = Self::score_metadata(
            title,
            artist,
            identity.duration_ms,
            payload.track_name.as_deref(),
            payload.artist_name.as_deref(),
            dur_ms,
            strict_artist,
        )?;

        let attribution = Some(format!(
            "LRCLIB — {} ({})",
            payload.track_name.as_deref().unwrap_or(&identity.title),
            payload.artist_name.as_deref().unwrap_or(artist)
        ));

        if let Some(synced) = payload.synced_lyrics.filter(|s| !s.trim().is_empty()) {
            let doc = parse_lrc(
                track_key,
                &synced,
                "LRCLIB",
                attribution.clone(),
                retrieved_at_ms,
            );
            if !doc.lines.is_empty() {
                let kind_bonus = if doc.kind == LyricsSyncKind::WordSynced {
                    60
                } else {
                    45
                };
                return Some(ScoredDoc {
                    score: meta_score + kind_bonus,
                    doc,
                });
            }
        }

        if let Some(plain) = payload.plain_lyrics.filter(|s| !s.trim().is_empty()) {
            let doc = parse_plain_lyrics(
                track_key,
                &plain,
                "LRCLIB",
                attribution.clone(),
                retrieved_at_ms,
            );
            if !doc.plain_paragraphs.is_empty() {
                return Some(ScoredDoc {
                    score: meta_score + 8,
                    doc,
                });
            }
        }

        if payload.instrumental.unwrap_or(false) {
            return Some(ScoredDoc {
                score: meta_score + 12,
                doc: LyricsDocument {
                    track_key: track_key.to_string(),
                    language: None,
                    kind: LyricsSyncKind::Plain,
                    lines: Vec::new(),
                    plain_paragraphs: vec!["Instrumental track".to_string()],
                    provider: "LRCLIB".to_string(),
                    attribution,
                    retrieved_at_ms,
                    confidence: 0.9,
                },
            });
        }

        None
    }

    async fn query_lrclib(
        &self,
        identity: &TrackIdentity,
        track_key: &str,
        title: &str,
        artist: &str,
        strict_artist: bool,
        q_only: Option<&str>,
        retrieved_at_ms: u64,
    ) -> Vec<ScoredDoc> {
        let mut results = Vec::new();
        let mut req = self.client.get(format!("{}/api/search", self.base_url));
        if let Some(q) = q_only {
            req = req.query(&[("q", q)]);
        } else {
            req = req.query(&[("track_name", title), ("artist_name", artist)]);
        }

        if let Ok(resp) = req.send().await {
            if resp.status().is_success() {
                if let Ok(candidates) = resp.json::<Vec<LrclibResponse>>().await {
                    for cand in candidates.into_iter().take(12) {
                        if let Some(scored) = Self::evaluate_lrclib_candidate(
                            identity,
                            title,
                            artist,
                            track_key,
                            cand,
                            strict_artist,
                            retrieved_at_ms,
                        ) {
                            results.push(scored);
                        }
                    }
                }
            }
        }
        results
    }

    async fn query_netease(
        &self,
        identity: &TrackIdentity,
        track_key: &str,
        title: &str,
        artist: &str,
        strict_artist: bool,
        retrieved_at_ms: u64,
    ) -> Vec<ScoredDoc> {
        let mut results = Vec::new();
        let query = if artist.trim().is_empty() {
            title.to_string()
        } else {
            format!("{title} {artist}")
        };
        let resp = self
            .client
            .post("https://music.163.com/api/cloudsearch/pc")
            .query(&[("s", query.as_str()), ("type", "1"), ("limit", "5")])
            .header("Referer", "https://music.163.com/")
            .send()
            .await;

        let Ok(resp) = resp else { return results };
        if !resp.status().is_success() {
            return results;
        }
        let Ok(parsed) = resp.json::<NeteaseSearchResp>().await else {
            return results;
        };
        let songs = parsed.result.and_then(|r| r.songs).unwrap_or_default();

        for song in songs.into_iter().take(4) {
            let song_artist = song
                .artists
                .first()
                .or_else(|| song.ar.first())
                .map(|a| a.name.as_str())
                .unwrap_or("");
            let song_dur = song.dt.or(song.duration);
            let Some(meta_score) = Self::score_metadata(
                title,
                artist,
                identity.duration_ms,
                Some(&song.name),
                Some(song_artist),
                song_dur,
                strict_artist,
            ) else {
                continue;
            };

            let lyr_resp = self
                .client
                .get("https://music.163.com/api/song/lyric")
                .query(&[
                    ("id", song.id.to_string().as_str()),
                    ("lv", "1"),
                    ("yv", "1"),
                    ("tv", "-1"),
                ])
                .header("Referer", "https://music.163.com/")
                .send()
                .await;

            let Ok(lyr_resp) = lyr_resp else { continue };
            if !lyr_resp.status().is_success() {
                continue;
            }
            let Ok(lyr_json) = lyr_resp.json::<NeteaseLyricResp>().await else {
                continue;
            };
            if let Some(raw_lrc) = lyr_json.lrc.and_then(|l| l.lyric) {
                let doc = parse_lrc(
                    track_key,
                    &raw_lrc,
                    "NetEase",
                    Some(format!("NetEase — {} ({})", song.name, song_artist)),
                    retrieved_at_ms,
                );
                if !doc.lines.is_empty() {
                    results.push(ScoredDoc {
                        score: meta_score + 42,
                        doc,
                    });
                    break;
                }
            }
        }
        results
    }

    async fn query_kugou(
        &self,
        identity: &TrackIdentity,
        track_key: &str,
        title: &str,
        artist: &str,
        strict_artist: bool,
        retrieved_at_ms: u64,
    ) -> Vec<ScoredDoc> {
        let mut results = Vec::new();
        let keyword = if artist.trim().is_empty() {
            title.to_string()
        } else {
            format!("{artist} - {title}")
        };

        let mut req = self
            .client
            .get("http://lyrics.kugou.com/search")
            .query(&[
                ("ver", "1"),
                ("man", "yes"),
                ("client", "pc"),
                ("keyword", keyword.as_str()),
            ]);
        if let Some(dur_ms) = identity.duration_ms {
            if dur_ms > 0 {
                let d_str = dur_ms.to_string();
                req = req.query(&[("duration", d_str.as_str())]);
            }
        }

        let Ok(resp) = req.send().await else {
            return results;
        };
        if !resp.status().is_success() {
            return results;
        }
        let Ok(parsed) = resp.json::<KugouSearchResp>().await else {
            return results;
        };

        for cand in parsed.candidates.unwrap_or_default().into_iter().take(4) {
            let Some(meta_score) = Self::score_metadata(
                title,
                artist,
                identity.duration_ms,
                cand.song.as_deref(),
                cand.singer.as_deref(),
                cand.duration,
                strict_artist,
            ) else {
                continue;
            };

            let dl_resp = self
                .client
                .get("http://lyrics.kugou.com/download")
                .query(&[
                    ("ver", "1"),
                    ("client", "pc"),
                    ("id", cand.id.as_str()),
                    ("accesskey", cand.accesskey.as_str()),
                    ("fmt", "lrc"),
                    ("charset", "utf8"),
                ])
                .send()
                .await;

            let Ok(dl_resp) = dl_resp else { continue };
            if !dl_resp.status().is_success() {
                continue;
            }
            let Ok(dl_json) = dl_resp.json::<KugouDownloadResp>().await else {
                continue;
            };
            if let Some(b64) = dl_json.content {
                if let Some(decoded) = decode_base64_bytes(&b64) {
                    if let Ok(raw_lrc) = String::from_utf8(decoded) {
                        let doc = parse_lrc(
                            track_key,
                            &raw_lrc,
                            "Kugou",
                            Some(format!(
                                "Kugou — {} ({})",
                                cand.song.as_deref().unwrap_or(title),
                                cand.singer.as_deref().unwrap_or(artist)
                            )),
                            retrieved_at_ms,
                        );
                        if !doc.lines.is_empty() {
                            results.push(ScoredDoc {
                                score: meta_score + 40,
                                doc,
                            });
                            break;
                        }
                    }
                }
            }
        }
        results
    }

    pub async fn fetch_lyrics(
        &self,
        identity: &TrackIdentity,
        retrieved_at_ms: u64,
    ) -> Result<LyricsDocument, LyricsError> {
        let track_key = build_track_key(identity);
        let raw_artist = identity.artists.first().map(String::as_str).unwrap_or("");
        let base_artist = clean_lookup_artist(raw_artist);
        let base_title = clean_lookup_title(&identity.title);

        if base_title.is_empty() {
            return Ok(LyricsDocument {
                track_key,
                language: None,
                kind: LyricsSyncKind::Unavailable,
                lines: Vec::new(),
                plain_paragraphs: Vec::new(),
                provider: "Multi-Source".to_string(),
                attribution: Some("No track title available".to_string()),
                retrieved_at_ms,
                confidence: 0.0,
            });
        }

        // Build clean search hypotheses: (title, artist, strict_artist_check)
        let mut pairs: Vec<(String, String, bool)> = Vec::new();
        if let Some((left, right)) = Self::split_artist_title_from_browser_title(&identity.title) {
            // Browser/YouTube almost always puts "Artist - Track Title" into page/tab title while artist can be "ChannelVEVO"
            let l_clean = Self::strip_featuring(&clean_lookup_title(&left));
            let r_clean = Self::strip_featuring(&clean_lookup_title(&right));
            pairs.push((r_clean.clone(), l_clean.clone(), true));
            pairs.push((l_clean, r_clean, true));
        }
        let core_title = Self::strip_featuring(&base_title);
        let core_artist = Self::strip_featuring(&base_artist);
        if !core_artist.is_empty() {
            pairs.push((core_title.clone(), core_artist.clone(), true));
        }

        let mut all_scored: Vec<ScoredDoc> = Vec::new();

        // 1. LRCLIB Exact /api/get fast path first
        if !base_artist.is_empty() {
            let mut req = self.client.get(format!("{}/api/get", self.base_url)).query(&[
                ("track_name", base_title.as_str()),
                ("artist_name", base_artist.as_str()),
            ]);
            if let Some(album) = &identity.album {
                if !album.trim().is_empty() {
                    req = req.query(&[("album_name", album.as_str())]);
                }
            }
            if let Some(dur_ms) = identity.duration_ms {
                if dur_ms > 0 {
                    let secs = (dur_ms / 1000).to_string();
                    req = req.query(&[("duration", secs.as_str())]);
                }
            }
            if let Ok(resp) = req.send().await {
                if resp.status().is_success() {
                    if let Ok(payload) = resp.json::<LrclibResponse>().await {
                        if let Some(scored) = Self::evaluate_lrclib_candidate(
                            identity,
                            &base_title,
                            &base_artist,
                            &track_key,
                            payload,
                            false,
                            retrieved_at_ms,
                        ) {
                            if scored.doc.kind == LyricsSyncKind::WordSynced
                                || scored.doc.kind == LyricsSyncKind::LineSynced
                            {
                                return Ok(scored.doc);
                            }
                            all_scored.push(scored);
                        }
                    }
                }
            }
        }

        // 2. Query LRCLIB, NetEase, and Kugou across primary/split pairs until strong synced LRC is found
        for (t, a, strict) in &pairs {
            let (lr, ne, kg) = tokio::join!(
                self.query_lrclib(identity, &track_key, t, a, *strict, None, retrieved_at_ms),
                self.query_netease(identity, &track_key, t, a, *strict, retrieved_at_ms),
                self.query_kugou(identity, &track_key, t, a, *strict, retrieved_at_ms),
            );
            all_scored.extend(lr);
            all_scored.extend(ne);
            all_scored.extend(kg);

            if all_scored.iter().any(|s| {
                s.score >= 110
                    && (s.doc.kind == LyricsSyncKind::WordSynced
                        || s.doc.kind == LyricsSyncKind::LineSynced)
            }) {
                break;
            }
        }

        // 3. Relaxed ?q= fallback across providers if strict artist was noisy (e.g. YouTube channel uploader differs from artist!)
        if !all_scored.iter().any(|s| {
            s.doc.kind == LyricsSyncKind::WordSynced || s.doc.kind == LyricsSyncKind::LineSynced
        }) {
            let search_title = Self::split_artist_title_from_browser_title(&identity.title)
                .map(|(_, r)| Self::strip_featuring(&clean_lookup_title(&r)))
                .unwrap_or_else(|| core_title.clone());
            let q = if core_artist.is_empty() {
                search_title.clone()
            } else {
                format!("{search_title} {core_artist}")
            };
            let (lr_q, ne_q, kg_q) = tokio::join!(
                self.query_lrclib(
                    identity,
                    &track_key,
                    &search_title,
                    &core_artist,
                    false,
                    Some(&q),
                    retrieved_at_ms
                ),
                self.query_netease(
                    identity,
                    &track_key,
                    &search_title,
                    "",
                    false,
                    retrieved_at_ms
                ),
                self.query_kugou(
                    identity,
                    &track_key,
                    &search_title,
                    "",
                    false,
                    retrieved_at_ms
                ),
            );
            all_scored.extend(lr_q);
            all_scored.extend(ne_q);
            all_scored.extend(kg_q);
        }

        all_scored.sort_by(|a, b| b.score.cmp(&a.score));
        if let Some(best) = all_scored.into_iter().next() {
            return Ok(best.doc);
        }

        Ok(LyricsDocument {
            track_key,
            language: None,
            kind: LyricsSyncKind::Unavailable,
            lines: Vec::new(),
            plain_paragraphs: Vec::new(),
            provider: "LRCLIB / NetEase / Kugou".to_string(),
            attribution: Some("No verified synced lyrics match".to_string()),
            retrieved_at_ms,
            confidence: 0.0,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_multi_timestamp_and_offset_lrc() {
        let sample = "\
[ar:Nadia Vale]
[offset:500]
[00:05.00][00:20.00]Raindrops gather
[00:10.50]Lantern reflections
";
        let doc = parse_lrc("k", sample, "Local LRC", None, 123);
        assert_eq!(doc.kind, LyricsSyncKind::LineSynced);
        assert_eq!(doc.lines.len(), 3);
        assert_eq!(doc.lines[0].start_ms, Some(4500));
        assert_eq!(doc.lines[1].start_ms, Some(10000));
        assert_eq!(doc.lines[2].start_ms, Some(19500));
    }

    #[test]
    fn cleans_youtube_music_and_browser_noise() {
        assert_eq!(
            clean_lookup_title("What's Up Danger (Official Audio) - YouTube Music"),
            "What's Up Danger"
        );
        assert_eq!(clean_lookup_artist("Blackway - Topic"), "Blackway");
    }

    #[test]
    fn enhanced_lrc_marks_word_synced() {
        let sample = "[00:01.00]<00:01.00>Hello <00:01.50>world\n";
        let doc = parse_lrc("k", sample, "Local", None, 0);
        assert_eq!(doc.kind, LyricsSyncKind::WordSynced);
        assert_eq!(doc.lines[0].words.len(), 2);
    }

    #[test]
    fn rejects_mismatched_artist_and_splits_browser_titles() {
        let split = LrclibProvider::split_artist_title_from_browser_title(
            "The Weeknd - Blinding Lights (Official Video) - YouTube",
        );
        assert_eq!(
            split,
            Some(("The Weeknd".to_string(), "Blinding Lights".to_string()))
        );
        // Must reject completely different artist when strict
        let mismatch = LrclibProvider::score_metadata(
            "Perfect",
            "Ed Sheeran",
            Some(263_000),
            Some("Perfect"),
            Some("Simple Plan"),
            Some(263_000),
            true,
        );
        assert!(mismatch.is_none());
    }

    #[test]
    fn filters_netease_credit_lines_and_caps_long_instrumental_gaps() {
        let sample = "\
[00:00.000] 作词 : Songwriter Name
[00:01.000] 作曲 : Composer Name
[00:12.000] First real lyric line
[00:42.000] Chorus starts here
";
        let doc = parse_lrc("k", sample, "NetEase", None, 0);
        assert_eq!(doc.lines.len(), 2);
        assert_eq!(doc.lines[0].text, "First real lyric line");
        let end0 = doc.lines[0].end_ms.unwrap();
        assert!(
            end0 < 25_000,
            "30s instrumental gap must not stretch line 0 to 42s (got {end0})"
        );
    }

    #[test]
    fn decodes_base64_kugou_lrc_cleanly() {
        let b64 = "WzAwOjEwLjAwXUhlbGxvIEt1Z291Cg=="; // "[00:10.00]Hello Kugou\n"
        let bytes = decode_base64_bytes(b64).expect("valid b64");
        let text = String::from_utf8(bytes).expect("utf8");
        let doc = parse_lrc("k", &text, "Kugou", None, 0);
        assert_eq!(doc.lines.len(), 1);
        assert_eq!(doc.lines[0].text, "Hello Kugou");
    }
}
