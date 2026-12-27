use aurora_core::{AudioFeatures, PaletteTokens};
use image::imageops::FilterType;
use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime};
use thiserror::Error;

pub const MAX_ARTWORK_BYTES: usize = 8 * 1024 * 1024;
pub const DEFAULT_CACHE_TTL_SECS: u64 = 7 * 24 * 3600;

#[derive(Debug, Error)]
pub enum VisualsError {
    #[error("unsupported or unsafe artwork URI")]
    UnsafeUri,
    #[error("artwork exceeds maximum byte limit")]
    TooLarge,
    #[error("failed to decode artwork image: {0}")]
    Decode(String),
    #[error("cache I/O error: {0}")]
    Io(#[from] std::io::Error),
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum ValidatedArtworkUri {
    DataImageBase64 { mime: String, payload_b64: String },
    FilePath(PathBuf),
    HttpsUrl(String),
}

pub fn validate_artwork_uri(uri: &str) -> Result<ValidatedArtworkUri, VisualsError> {
    let trimmed = uri.trim();
    if trimmed.is_empty() || trimmed.len() > MAX_ARTWORK_BYTES * 2 {
        return Err(VisualsError::UnsafeUri);
    }

    if let Some(rest) = trimmed.strip_prefix("data:") {
        let Some((meta, data)) = rest.split_once(',') else {
            return Err(VisualsError::UnsafeUri);
        };
        let lower_meta = meta.to_ascii_lowercase();
        let allowed_mime = if lower_meta.starts_with("image/png;base64") {
            "image/png"
        } else if lower_meta.starts_with("image/jpeg;base64")
            || lower_meta.starts_with("image/jpg;base64")
        {
            "image/jpeg"
        } else if lower_meta.starts_with("image/webp;base64") {
            "image/webp"
        } else if lower_meta.starts_with("image/gif;base64") {
            "image/gif"
        } else {
            return Err(VisualsError::UnsafeUri);
        };
        return Ok(ValidatedArtworkUri::DataImageBase64 {
            mime: allowed_mime.to_string(),
            payload_b64: data.to_string(),
        });
    }

    if let Some(raw_path) = trimmed.strip_prefix("file://") {
        let normalized = if cfg!(windows) && raw_path.starts_with('/') {
            &raw_path[1..]
        } else {
            raw_path
        };
        let decoded = normalized.replace("%20", " ");
        let path = PathBuf::from(decoded);
        if path.as_os_str().is_empty() {
            return Err(VisualsError::UnsafeUri);
        }
        return Ok(ValidatedArtworkUri::FilePath(path));
    }

    if trimmed.starts_with("https://") {
        return Ok(ValidatedArtworkUri::HttpsUrl(trimmed.to_string()));
    }

    Err(VisualsError::UnsafeUri)
}

fn to_hex(r: u8, g: u8, b: u8) -> String {
    format!("#{r:02x}{g:02x}{b:02x}")
}

fn scale_muted(c: (u8, u8, u8), factor: f32, floor: u8, ceil: u8) -> (u8, u8, u8) {
    let clamp_ch = |v: u8| -> u8 {
        let scaled = (v as f32 * factor).round() as i32;
        scaled.clamp(floor as i32, ceil as i32) as u8
    };
    (clamp_ch(c.0), clamp_ch(c.1), clamp_ch(c.2))
}

fn rgb_to_hsv(r: u8, g: u8, b: u8) -> (f32, f32, f32) {
    let rf = r as f32 / 255.0;
    let gf = g as f32 / 255.0;
    let bf = b as f32 / 255.0;
    let max = rf.max(gf).max(bf);
    let min = rf.min(gf).min(bf);
    let d = max - min;
    let h = if d < 1e-5 {
        0.0
    } else if (max - rf).abs() < 1e-5 {
        60.0 * (((gf - bf) / d).rem_euclid(6.0))
    } else if (max - gf).abs() < 1e-5 {
        60.0 * (((bf - rf) / d) + 2.0)
    } else {
        60.0 * (((rf - gf) / d) + 4.0)
    };
    let s = if max < 1e-5 { 0.0 } else { d / max };
    (h, s, max)
}

fn hsv_to_rgb(h: f32, s: f32, v: f32) -> (u8, u8, u8) {
    let c = v * s;
    let x = c * (1.0 - ((h / 60.0).rem_euclid(2.0) - 1.0).abs());
    let m = v - c;
    let (r1, g1, b1) = match (h / 60.0).floor() as i32 {
        0 => (c, x, 0.0),
        1 => (x, c, 0.0),
        2 => (0.0, c, x),
        3 => (0.0, x, c),
        4 => (x, 0.0, c),
        _ => (c, 0.0, x),
    };
    (
        ((r1 + m) * 255.0).round().clamp(0.0, 255.0) as u8,
        ((g1 + m) * 255.0).round().clamp(0.0, 255.0) as u8,
        ((b1 + m) * 255.0).round().clamp(0.0, 255.0) as u8,
    )
}

fn boost_vivid(c: (u8, u8, u8)) -> (u8, u8, u8) {
    let (h, s, v) = rgb_to_hsv(c.0, c.1, c.2);
    // Preserve pure hue chroma (no grey floor lifting!) while bringing neon glow to full radiance.
    let target_s = if s < 0.08 { s } else { (s * 1.18).clamp(0.76, 1.0) };
    let target_v = v.max(0.94).min(1.0);
    hsv_to_rgb(h, target_s, target_v)
}

pub fn extract_palette_from_bytes(bytes: &[u8]) -> Result<PaletteTokens, VisualsError> {
    if bytes.len() > MAX_ARTWORK_BYTES {
        return Err(VisualsError::TooLarge);
    }

    let img = image::load_from_memory(bytes).map_err(|e| VisualsError::Decode(e.to_string()))?;
    let thumb = img.resize_exact(32, 32, FilterType::Triangle).to_rgb8();

    let mut buckets: HashMap<(u8, u8, u8), (u32, u64, u64, u64)> = HashMap::new();
    for pixel in thumb.pixels() {
        let [r, g, b] = pixel.0;
        let lum = (r as u16 + g as u16 + b as u16) / 3;
        if lum < 12 || lum > 246 {
            continue;
        }
        let key = (r >> 4, g >> 4, b >> 4);
        let entry = buckets.entry(key).or_insert((0, 0, 0, 0));
        entry.0 += 1;
        entry.1 += r as u64;
        entry.2 += g as u64;
        entry.3 += b as u64;
    }

    if buckets.is_empty() {
        return Ok(PaletteTokens::default());
    }

    let mut ranked: Vec<(f32, f32, (u8, u8, u8))> = buckets
        .into_values()
        .map(|(count, sr, sg, sb)| {
            let avg = (
                (sr / count as u64) as u8,
                (sg / count as u64) as u8,
                (sb / count as u64) as u8,
            );
            let (h, s, v) = rgb_to_hsv(avg.0, avg.1, avg.2);
            // Strongly favor genuinely vibrant chromatic pixels from album art over dark/grey background fill.
            let chroma_weight = 1.0 + (s * s) * 18.0 + if v > 0.25 { 0.8 } else { 0.0 };
            let score = (count as f32) * chroma_weight;
            (score, h, avg)
        })
        .collect();

    ranked.sort_by(|a, b| b.0.partial_cmp(&a.0).unwrap_or(std::cmp::Ordering::Equal));

    let first = ranked[0].2;
    let first_h = ranked[0].1;
    // Prefer a secondary color with distinct hue separation so borders have rich dual-color album gradients.
    let second_entry = ranked
        .iter()
        .skip(1)
        .find(|(_, h, _)| {
            let diff = (h - first_h).abs();
            let hue_dist = diff.min(360.0 - diff);
            hue_dist >= 32.0
        })
        .or_else(|| ranked.get(1));
    let second = second_entry.map(|x| x.2).unwrap_or_else(|| {
        let (_, s, v) = rgb_to_hsv(first.0, first.1, first.2);
        hsv_to_rgb((first_h + 38.0).rem_euclid(360.0), s.max(0.75), v.max(0.9))
    });
    let third = ranked.get(2).map(|x| x.2).unwrap_or(second);

    let bg1 = scale_muted(first, 0.36, 12, 64);
    let bg2 = scale_muted(second, 0.32, 12, 58);
    let bg3 = scale_muted(third, 0.22, 8, 42);
    let glow = boost_vivid(first);
    let accent = boost_vivid(second);

    Ok(PaletteTokens {
        primary: to_hex(bg1.0, bg1.1, bg1.2),
        secondary: to_hex(bg2.0, bg2.1, bg2.2),
        tertiary: to_hex(bg3.0, bg3.1, bg3.2),
        glow: to_hex(glow.0, glow.1, glow.2),
        accent: to_hex(accent.0, accent.1, accent.2),
    })
}

pub struct ArtworkCache {
    dir: PathBuf,
    max_bytes: u64,
    ttl: Duration,
}

impl ArtworkCache {
    pub fn new(dir: impl AsRef<Path>, max_mb: u64) -> Result<Self, VisualsError> {
        let path = dir.as_ref().to_path_buf();
        fs::create_dir_all(&path)?;
        Ok(Self {
            dir: path,
            max_bytes: max_mb.max(4) * 1024 * 1024,
            ttl: Duration::from_secs(DEFAULT_CACHE_TTL_SECS),
        })
    }

    pub fn cache_key_for(input: &str) -> String {
        let mut hash: u64 = 0xcbf29ce484222325;
        for b in input.as_bytes() {
            hash ^= *b as u64;
            hash = hash.wrapping_mul(0x100000001b3);
        }
        format!("{hash:016x}.bin")
    }

    pub fn get(&self, key: &str) -> Option<Vec<u8>> {
        let path = self.dir.join(Self::cache_key_for(key));
        let meta = fs::metadata(&path).ok()?;
        let modified = meta.modified().ok()?;
        if SystemTime::now().duration_since(modified).ok()? > self.ttl {
            let _ = fs::remove_file(&path);
            return None;
        }
        fs::read(&path).ok()
    }

    pub fn put(&self, key: &str, bytes: &[u8]) -> Result<(), VisualsError> {
        if bytes.len() > MAX_ARTWORK_BYTES {
            return Err(VisualsError::TooLarge);
        }
        let path = self.dir.join(Self::cache_key_for(key));
        fs::write(&path, bytes)?;
        self.evict_if_needed()?;
        Ok(())
    }

    pub fn clear(&self) -> Result<u64, VisualsError> {
        let mut removed = 0u64;
        if !self.dir.exists() {
            return Ok(0);
        }
        for entry in fs::read_dir(&self.dir)? {
            let entry = entry?;
            if entry.file_type()?.is_file() {
                fs::remove_file(entry.path())?;
                removed += 1;
            }
        }
        Ok(removed)
    }

    pub fn evict_if_needed(&self) -> Result<(), VisualsError> {
        let mut files: Vec<(PathBuf, u64, SystemTime)> = Vec::new();
        let mut total = 0u64;

        for entry in fs::read_dir(&self.dir)? {
            let entry = entry?;
            let meta = entry.metadata()?;
            if meta.is_file() {
                let len = meta.len();
                let mtime = meta.modified().unwrap_or(SystemTime::UNIX_EPOCH);
                total += len;
                files.push((entry.path(), len, mtime));
            }
        }

        if total <= self.max_bytes {
            return Ok(());
        }

        files.sort_by_key(|(_, _, mtime)| *mtime);
        for (path, len, _) in files {
            if total <= self.max_bytes {
                break;
            }
            if fs::remove_file(path).is_ok() {
                total = total.saturating_sub(len);
            }
        }
        Ok(())
    }
}

#[derive(Debug, Default, Clone)]
pub struct AudioFeatureSmoother {
    current: AudioFeatures,
    rms_avg: f32,
}

impl AudioFeatureSmoother {
    pub fn reset(&mut self) {
        self.current = AudioFeatures::default();
        self.rms_avg = 0.0;
    }

    pub fn smooth(&mut self, incoming: &AudioFeatures) -> AudioFeatures {
        if !incoming.active {
            self.reset();
            return self.current.clone();
        }
        let lerp = |prev: f32, next: f32| -> f32 {
            let alpha = if next > prev { 0.45 } else { 0.18 };
            (prev + (next.clamp(0.0, 1.0) - prev) * alpha).clamp(0.0, 1.0)
        };
        let rms = lerp(self.current.rms, incoming.rms);
        self.rms_avg = self.rms_avg * 0.92 + rms * 0.08;
        let transient = ((rms - self.rms_avg) * 4.5).clamp(0.0, 1.0);
        let beat_pulse = (self.current.beat_pulse * 0.72).max(transient);

        self.current.active = true;
        if self.current.source_name != incoming.source_name {
            self.current.source_name = incoming.source_name.clone();
        }
        self.current.rms = rms;
        self.current.peak = lerp(self.current.peak, incoming.peak);
        self.current.low = lerp(self.current.low, incoming.low);
        self.current.mid = lerp(self.current.mid, incoming.mid);
        self.current.high = lerp(self.current.high, incoming.high);
        self.current.beat_pulse = beat_pulse;
        self.current.sampled_at_ms = incoming.sampled_at_ms;
        self.current.clone()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use image::{ImageBuffer, Rgb};
    use std::io::Cursor;

    #[test]
    fn uri_validation_rejects_unsafe_schemes() {
        assert!(validate_artwork_uri("javascript:alert(1)").is_err());
        assert!(validate_artwork_uri("http://example.com/art.png").is_err());
        assert!(validate_artwork_uri("data:image/svg+xml;base64,AAAA").is_err());
        assert!(validate_artwork_uri("https://cdn.example.com/cover.jpg").is_ok());
        assert!(validate_artwork_uri("data:image/png;base64,iVBOR").is_ok());
        assert!(validate_artwork_uri("file:///C:/temp/cover.png").is_ok());
    }

    #[test]
    fn extracts_muted_palette_from_valid_png() {
        let img = ImageBuffer::from_pixel(16, 16, Rgb([210u8, 120u8, 70u8]));
        let mut buf = Cursor::new(Vec::new());
        img.write_to(&mut buf, image::ImageFormat::Png).unwrap();
        let palette = extract_palette_from_bytes(buf.get_ref()).unwrap();
        assert!(palette.primary.starts_with('#'));
        assert_eq!(palette.primary.len(), 7);
    }

    #[test]
    fn extracts_vivid_saturated_crimson_glow_from_red_cover() {
        let img = ImageBuffer::from_pixel(16, 16, Rgb([220u8, 18u8, 34u8]));
        let mut buf = Cursor::new(Vec::new());
        img.write_to(&mut buf, image::ImageFormat::Png).unwrap();
        let palette = extract_palette_from_bytes(buf.get_ref()).unwrap();
        let r = u8::from_str_radix(&palette.glow[1..3], 16).unwrap();
        let g = u8::from_str_radix(&palette.glow[3..5], 16).unwrap();
        assert!(r > 220 && g < 35, "Expected pure vivid red glow, got {}", palette.glow);
    }

    #[test]
    fn audio_smoother_computes_beat_pulse_and_resets_cleanly() {
        let mut smoother = AudioFeatureSmoother::default();
        let active = AudioFeatures {
            active: true,
            source_name: Some("Loopback".to_string()),
            rms: 0.75,
            peak: 0.9,
            low: 0.8,
            mid: 0.5,
            high: 0.3,
            beat_pulse: 0.0,
            sampled_at_ms: 100,
        };
        let s1 = smoother.smooth(&active);
        assert!(s1.active && s1.beat_pulse > 0.0);

        let stopped = AudioFeatures::default();
        let s2 = smoother.smooth(&stopped);
        assert!(!s2.active && s2.beat_pulse == 0.0);
    }
}
