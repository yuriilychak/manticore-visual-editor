//! Import RGBA directly into libwebp's lossy planes. The high-level encoder
//! also keeps an ARGB copy and repeats the conversion for each quality.
use super::Result;
use libwebp_sys::{
    WebPConfig, WebPEncode, WebPMemoryWrite, WebPMemoryWriter, WebPMemoryWriterClear,
    WebPMemoryWriterInit, WebPPicture, WebPPictureFree, WebPPictureImportRGBA,
};
use std::mem::MaybeUninit;

pub(super) struct Yuva {
    picture: WebPPicture,
    writer: WebPMemoryWriter,
}

impl Yuva {
    pub(super) fn new(page: &[u8], width: u32, height: u32) -> Result<Self> {
        if !(1..=16383).contains(&width)
            || !(1..=16383).contains(&height)
            || page.len() != (width * height * 4) as usize
        {
            return Err("Invalid WebP page dimensions".into());
        }
        let mut picture = WebPPicture::new().map_err(|_| "WebP picture initialization failed")?;
        picture.width = width as i32;
        picture.height = height as i32;
        picture.use_argb = 0;
        picture.writer = Some(WebPMemoryWrite);
        // The C initializer leaves the reserved pad field untouched.
        let mut writer = MaybeUninit::zeroed();
        // SAFETY: libwebp initializes the writer before its first use.
        let writer = unsafe {
            WebPMemoryWriterInit(writer.as_mut_ptr());
            writer.assume_init()
        };
        let mut image = Self { picture, writer };
        // SAFETY: the checked slice contains exactly height complete RGBA rows.
        // The import copies the pixels into planes owned by the picture.
        if unsafe { WebPPictureImportRGBA(&mut image.picture, page.as_ptr(), width as i32 * 4) }
            == 0
        {
            return Err("WebP pixel conversion failed".into());
        }
        Ok(image)
    }

    pub(super) fn encode(&mut self, quality: f32) -> Result<&[u8]> {
        let mut config = WebPConfig::new().map_err(|_| "WebP configuration failed")?;
        config.quality = quality;
        // Preserve transparent pixels and leave show_compressed off so the
        // next quality reads the same planes.
        config.exact = 1;
        self.writer.size = 0;
        self.picture.custom_ptr = std::ptr::from_mut(&mut self.writer).cast();
        // SAFETY: WebPEncode uses the writer synchronously. Both fields stay
        // live and stationary until it returns. No callback outlives the call.
        let ok = unsafe { WebPEncode(&config, &mut self.picture) };
        self.picture.custom_ptr = std::ptr::null_mut();
        if ok == 0 || self.writer.mem.is_null() {
            return Err(format!("WebP encoding failed: {:?}", self.picture.error_code).into());
        }
        // SAFETY: the writer owns size initialized bytes until the next
        // mutable borrow or drop, both excluded by the returned lifetime.
        Ok(unsafe { std::slice::from_raw_parts(self.writer.mem, self.writer.size) })
    }
}

impl Drop for Yuva {
    fn drop(&mut self) {
        // SAFETY: both objects were initialized by libwebp and have one owner.
        unsafe {
            WebPMemoryWriterClear(&mut self.writer);
            WebPPictureFree(&mut self.picture);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validates_input_before_import() {
        assert!(Yuva::new(&[], 0, 1).is_err());
        assert!(Yuva::new(&[0; 3], 1, 1).is_err());
        assert!(Yuva::new(&[], u32::MAX, 2).is_err());
    }

    #[test]
    fn reused_planes_match_fresh_rgba_encodes() {
        for (width, height, opaque) in [
            (1, 1, false),
            (37, 51, true),
            (64, 64, false),
            (137, 89, false),
        ] {
            let mut pixels = Vec::new();
            for i in 0..width * height {
                let alpha = if opaque { 255 } else { (i * 23) as u8 };
                pixels.extend_from_slice(&[i as u8, (i * 7) as u8, (i >> 4) as u8, alpha]);
            }
            let mut image = Yuva::new(&pixels, width, height).unwrap();
            let reference = webp::Encoder::from_rgba(&pixels, width, height);
            for quality in [75., 85., 95., 75.] {
                let mut config = WebPConfig::new().unwrap();
                config.exact = 1;
                config.quality = quality;
                let expected = reference.encode_advanced(&config).unwrap();
                assert_eq!(image.encode(quality).unwrap(), &*expected);
            }
        }
    }
}
