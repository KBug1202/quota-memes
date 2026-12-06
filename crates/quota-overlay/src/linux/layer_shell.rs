use gtk::gdk;
use gtk::prelude::ObjectType;
use std::ffi::{c_char, c_int, c_void, CString};

#[repr(i32)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
#[allow(dead_code)]
pub enum Layer {
    Background = 0,
    Bottom = 1,
    Top = 2,
    Overlay = 3,
}

#[repr(i32)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
#[allow(dead_code)]
pub enum Edge {
    Left = 0,
    Right = 1,
    Top = 2,
    Bottom = 3,
}

#[repr(i32)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
#[allow(dead_code)]
pub enum KeyboardMode {
    None = 0,
    Exclusive = 1,
    OnDemand = 2,
}

extern "C" {
    fn gtk_layer_is_supported() -> c_int;
    fn gtk_layer_init_for_window(window: *mut c_void);
    fn gtk_layer_set_layer(window: *mut c_void, layer: c_int);
    fn gtk_layer_set_namespace(window: *mut c_void, name_space: *const c_char);
    fn gtk_layer_set_keyboard_mode(window: *mut c_void, mode: c_int);
    fn gtk_layer_set_exclusive_zone(window: *mut c_void, exclusive_zone: c_int);
    fn gtk_layer_set_anchor(window: *mut c_void, edge: c_int, anchor_to_edge: c_int);
    fn gtk_layer_set_margin(window: *mut c_void, edge: c_int, margin_size: c_int);
    fn gtk_layer_set_monitor(window: *mut c_void, monitor: *mut c_void);
}

pub fn is_supported() -> bool {
    unsafe { gtk_layer_is_supported() != 0 }
}

pub fn init_for_window(window: &gtk::Window) {
    unsafe { gtk_layer_init_for_window(window.as_ptr() as *mut c_void) }
}

pub fn set_layer(window: &gtk::Window, layer: Layer) {
    unsafe { gtk_layer_set_layer(window.as_ptr() as *mut c_void, layer as c_int) }
}

pub fn set_namespace(window: &gtk::Window, namespace: &str) {
    if let Ok(cstr) = CString::new(namespace) {
        unsafe { gtk_layer_set_namespace(window.as_ptr() as *mut c_void, cstr.as_ptr()) }
    }
}

pub fn set_keyboard_mode(window: &gtk::Window, mode: KeyboardMode) {
    unsafe { gtk_layer_set_keyboard_mode(window.as_ptr() as *mut c_void, mode as c_int) }
}

pub fn set_exclusive_zone(window: &gtk::Window, zone: i32) {
    unsafe { gtk_layer_set_exclusive_zone(window.as_ptr() as *mut c_void, zone as c_int) }
}

pub fn set_anchor(window: &gtk::Window, edge: Edge, anchor: bool) {
    unsafe {
        gtk_layer_set_anchor(
            window.as_ptr() as *mut c_void,
            edge as c_int,
            if anchor { 1 } else { 0 },
        )
    }
}

pub fn set_margin(window: &gtk::Window, edge: Edge, margin: i32) {
    unsafe { gtk_layer_set_margin(window.as_ptr() as *mut c_void, edge as c_int, margin as c_int) }
}

pub fn set_monitor(window: &gtk::Window, monitor: Option<&gdk::Monitor>) {
    let ptr = monitor
        .map(|m| m.as_ptr() as *mut c_void)
        .unwrap_or(std::ptr::null_mut());
    unsafe { gtk_layer_set_monitor(window.as_ptr() as *mut c_void, ptr) }
}
