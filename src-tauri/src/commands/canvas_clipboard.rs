//! Store node metadata in a private clipboard format, alongside a real image.
//! Other applications consume the image; canvas paste restores the node.
const FORMAT: &str = "application/x-open-storyboard-canvas";
const PREFIX: &str = "Open Storyboard Canvas clipboard v1\n";
const MAX_BYTES: usize = 128 * 1024 * 1024;

fn validate(snapshot: &str) -> Result<(), String> {
    if snapshot.len() > MAX_BYTES || !snapshot.starts_with(PREFIX) {
        return Err("画布复制数据无效或过大，请重新选择节点复制。".into());
    }
    Ok(())
}

#[cfg(target_os = "macos")]
pub fn write(image: &image::DynamicImage, snapshot: &str) -> Result<(), String> {
    write_to_board(
        &objc2_app_kit::NSPasteboard::generalPasteboard(),
        image,
        snapshot,
    )
}

#[cfg(target_os = "macos")]
fn write_to_board(
    board: &objc2_app_kit::NSPasteboard,
    image: &image::DynamicImage,
    snapshot: &str,
) -> Result<(), String> {
    use objc2_app_kit::NSPasteboardTypePNG;
    use objc2_foundation::{NSData, NSString};
    validate(snapshot)?;
    let mut png = std::io::Cursor::new(Vec::new());
    image
        .write_to(&mut png, image::ImageFormat::Png)
        .map_err(|error| error.to_string())?;
    let data = NSData::with_bytes(png.get_ref());
    let format = NSString::from_str(FORMAT);
    let metadata = NSString::from_str(snapshot);
    board.clearContents();
    if !board.setData_forType(Some(&data), unsafe { NSPasteboardTypePNG })
        || !board.setString_forType(&metadata, &format)
    {
        return Err("无法将图片和节点信息写入剪贴板，请重试。".into());
    }
    Ok(())
}

#[cfg(target_os = "macos")]
pub fn read() -> Result<Option<String>, String> {
    read_from_board(&objc2_app_kit::NSPasteboard::generalPasteboard())
}

#[cfg(target_os = "macos")]
fn read_from_board(board: &objc2_app_kit::NSPasteboard) -> Result<Option<String>, String> {
    use objc2_foundation::NSString;
    let value = board.stringForType(&NSString::from_str(FORMAT));
    value
        .map(|value| {
            let text = value.to_string();
            validate(&text)?;
            Ok(text)
        })
        .transpose()
}

#[cfg(target_os = "windows")]
pub fn write(image: &image::DynamicImage, snapshot: &str) -> Result<(), String> {
    validate(snapshot)?;
    let mut png = std::io::Cursor::new(Vec::new());
    let mut bmp = std::io::Cursor::new(Vec::new());
    image
        .write_to(&mut png, image::ImageFormat::Png)
        .map_err(|error| error.to_string())?;
    image
        .write_to(&mut bmp, image::ImageFormat::Bmp)
        .map_err(|error| error.to_string())?;
    let png_format = clipboard_win::register_format("PNG").ok_or("无法注册图片剪贴板格式")?;
    let graph_format = clipboard_win::register_format(FORMAT).ok_or("无法注册画布剪贴板格式")?;
    let _guard = clipboard_win::Clipboard::new_attempts(10).map_err(|error| error.to_string())?;
    // One clipboard ownership window for all formats. set_bitmap clears the old contents.
    clipboard_win::raw::set_bitmap(bmp.get_ref()).map_err(|error| error.to_string())?;
    clipboard_win::raw::set_without_clear(png_format.get(), png.get_ref())
        .map_err(|error| error.to_string())?;
    clipboard_win::raw::set_without_clear(graph_format.get(), snapshot.as_bytes())
        .map_err(|error| error.to_string())?;
    Ok(())
}

#[cfg(target_os = "windows")]
pub fn read() -> Result<Option<String>, String> {
    let format = clipboard_win::register_format(FORMAT).ok_or("无法注册画布剪贴板格式")?;
    let _guard = clipboard_win::Clipboard::new_attempts(10).map_err(|error| error.to_string())?;
    if !clipboard_win::is_format_avail(format.get()) {
        return Ok(None);
    }
    if clipboard_win::size(format.get()).is_some_and(|size| size.get() > MAX_BYTES) {
        return Err("画布复制数据过大，请分批复制。".into());
    }
    let mut bytes = Vec::new();
    clipboard_win::raw::get_vec(format.get(), &mut bytes).map_err(|error| error.to_string())?;
    // GlobalAlloc may round its block size up; remove only its NUL padding.
    while bytes.last() == Some(&0) {
        bytes.pop();
    }
    let text = String::from_utf8(bytes).map_err(|_| "画布复制数据已损坏")?;
    validate(&text)?;
    Ok(Some(text))
}

#[cfg(not(any(target_os = "macos", target_os = "windows")))]
pub fn write(_image: &image::DynamicImage, _snapshot: &str) -> Result<(), String> {
    Err("此系统暂不支持同时复制图片与节点信息，请使用节点菜单复制图片。".into())
}

#[cfg(not(any(target_os = "macos", target_os = "windows")))]
pub fn read() -> Result<Option<String>, String> {
    Ok(None)
}

#[cfg(all(test, target_os = "macos"))]
mod tests {
    use super::*;
    use objc2_app_kit::{NSPasteboard, NSPasteboardTypePNG, NSPasteboardTypeString};

    #[test]
    fn image_and_node_metadata_round_trip_without_plain_text_on_isolated_pasteboard() {
        // A unique pasteboard never reads or modifies the user's system clipboard.
        let board = NSPasteboard::pasteboardWithUniqueName();
        let snapshot = format!("{PREFIX}{{\"version\":1,\"nodes\":[]}}");
        let image = image::DynamicImage::new_rgba8(2, 3);
        write_to_board(&board, &image, &snapshot).unwrap();
        assert_eq!(read_from_board(&board).unwrap(), Some(snapshot));
        assert!(board
            .stringForType(unsafe { NSPasteboardTypeString })
            .is_none());
        let png = board.dataForType(unsafe { NSPasteboardTypePNG }).unwrap();
        let decoded = image::load_from_memory(&png.to_vec()).unwrap();
        assert_eq!((decoded.width(), decoded.height()), (2, 3));
        board.clearContents();
        assert_eq!(read_from_board(&board).unwrap(), None);
    }
}
