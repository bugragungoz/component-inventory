//! Reads the text of a scanned page with the text recognition that is part of Windows. It works
//! without a network, and the page never leaves the computer. Other systems answer `unsupported`.

use inventory_core::ApiError;
use serde::Serialize;

/// A word and its place on the picture, in pixels from the top left corner.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Word {
    pub text: String,
    pub x: f32,
    pub y: f32,
    pub w: f32,
    pub h: f32,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Recognized {
    pub width: u32,
    pub height: u32,
    /// How far the text is turned clockwise, in degrees.
    pub angle: f64,
    pub lines: Vec<Vec<Word>>,
}

/// Recognizes the text of one page. The body of the request is a PNG picture.
#[tauri::command]
pub async fn recognize_text(request: tauri::ipc::Request<'_>) -> Result<Recognized, ApiError> {
    let tauri::ipc::InvokeBody::Raw(png) = request.body() else {
        return Err(ApiError::new("invalid_input", "a picture is needed"));
    };
    let png = png.clone();
    tauri::async_runtime::spawn_blocking(move || recognize(&png)).await.map_err(|e| ApiError::new("internal", e.to_string()))?
}

#[cfg(not(windows))]
pub fn recognize(_png: &[u8]) -> Result<Recognized, ApiError> {
    Err(ApiError::new("unsupported", "text recognition needs Windows"))
}

#[cfg(windows)]
pub fn recognize(png: &[u8]) -> Result<Recognized, ApiError> {
    use windows::core::HSTRING;
    use windows::Globalization::Language;
    use windows::Graphics::Imaging::{
        BitmapAlphaMode, BitmapDecoder, BitmapInterpolationMode, BitmapPixelFormat, BitmapTransform, ColorManagementMode,
        ExifOrientationMode,
    };
    use windows::Media::Ocr::OcrEngine;
    use windows::Storage::Streams::{DataWriter, InMemoryRandomAccessStream};

    let failed = |e: windows::core::Error| ApiError::new("ocr_failed", e.message());
    // Turkish first: it reads the letters of the other languages in Latin script too.
    let engine = ["tr", "en-US", "de"]
        .iter()
        .find_map(|tag| OcrEngine::TryCreateFromLanguage(&Language::CreateLanguage(&HSTRING::from(*tag)).ok()?).ok())
        .or_else(|| OcrEngine::TryCreateFromUserProfileLanguages().ok())
        .ok_or_else(|| ApiError::new("unsupported", "Windows has no text recognition installed"))?;

    let read = || -> windows::core::Result<Recognized> {
        let stream = InMemoryRandomAccessStream::new()?;
        let writer = DataWriter::CreateDataWriter(&stream)?;
        writer.WriteBytes(png)?;
        writer.StoreAsync()?.get()?;
        writer.DetachStream()?;
        stream.Seek(0)?;
        let decoder = BitmapDecoder::CreateAsync(&stream)?.get()?;
        let (width, height) = (decoder.PixelWidth()?, decoder.PixelHeight()?);
        let limit = OcrEngine::MaxImageDimension()?;
        let bitmap = if width.max(height) <= limit {
            decoder.GetSoftwareBitmapAsync()?.get()?
        } else {
            // Older versions of Windows take smaller pictures only.
            let scale = f64::from(limit) / f64::from(width.max(height));
            let smaller = BitmapTransform::new()?;
            smaller.SetScaledWidth((f64::from(width) * scale) as u32)?;
            smaller.SetScaledHeight((f64::from(height) * scale) as u32)?;
            smaller.SetInterpolationMode(BitmapInterpolationMode::Fant)?;
            decoder
                .GetSoftwareBitmapTransformedAsync(
                    BitmapPixelFormat::Bgra8,
                    BitmapAlphaMode::Premultiplied,
                    &smaller,
                    ExifOrientationMode::IgnoreExifOrientation,
                    ColorManagementMode::DoNotColorManage,
                )?
                .get()?
        };
        let result = engine.RecognizeAsync(&bitmap)?.get()?;
        let mut lines = Vec::new();
        for line in result.Lines()? {
            let mut words = Vec::new();
            for word in line.Words()? {
                let r = word.BoundingRect()?;
                words.push(Word { text: word.Text()?.to_string(), x: r.X, y: r.Y, w: r.Width, h: r.Height });
            }
            lines.push(words);
        }
        // No angle is reported for a page without text.
        let angle = result.TextAngle().and_then(|a| a.Value()).unwrap_or(0.0);
        Ok(Recognized { width: bitmap.PixelWidth()? as u32, height: bitmap.PixelHeight()? as u32, angle, lines })
    };
    read().map_err(failed)
}

#[cfg(all(test, windows))]
mod tests {
    use super::*;

    #[test]
    fn reads_the_words_of_a_page_with_their_places() {
        let page = match recognize(include_bytes!("../../test-fixtures/orders/scanned-line.png")) {
            // Windows without a language pack (some build servers) has nothing to recognize with.
            Err(e) if e.code == "unsupported" => return,
            other => other.expect("the picture is read"),
        };
        let words: Vec<&Word> = page.lines.iter().flatten().collect();
        let text = words.iter().map(|w| w.text.as_str()).collect::<Vec<_>>().join(" ");
        assert!(text.contains("LM358DR") && text.contains("Adet"), "{text}");
        let of = |t: &str| words.iter().find(|w| w.text.contains(t)).unwrap();
        assert!(of("LM358DR").x < of("Adet").x);
        assert!(words.iter().all(|w| w.w > 0.0 && w.h > 0.0 && w.x + w.w <= page.width as f32));
    }

    #[test]
    fn says_that_something_else_is_not_a_picture() {
        let e = recognize(b"not a picture").unwrap_err();
        assert!(e.code == "ocr_failed" || e.code == "unsupported", "{e:?}");
    }
}
