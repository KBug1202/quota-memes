use crate::models::{OverlayConfigSlice, OverlayEvent, PluginConfig};
use crate::storage::get_runtime_dir;
use std::env;
use std::io::{BufRead, BufReader, Write};
use std::net::{SocketAddr, TcpListener, TcpStream};
use std::path::PathBuf;
use std::time::Duration;

#[cfg(unix)]
use std::os::unix::net::{UnixListener, UnixStream};

pub const DEFAULT_TCP_PORT: u16 = 47891;

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum IpcEndpoint {
    Unix(PathBuf),
    Tcp { host: String, port: u16 },
}

pub fn get_socket_path() -> PathBuf {
    if let Ok(sock) = env::var("QUOTA_MEMES_SOCKET") {
        let trimmed = sock.trim();
        if !trimmed.is_empty() {
            return PathBuf::from(trimmed);
        }
    }
    get_runtime_dir().join("quota-memes.sock")
}

pub fn get_ipc_endpoint() -> IpcEndpoint {
    if let Ok(raw_port) = env::var("QUOTA_MEMES_PORT") {
        if let Ok(port) = raw_port.trim().parse::<u16>() {
            if port > 0 {
                return IpcEndpoint::Tcp {
                    host: "127.0.0.1".to_string(),
                    port,
                };
            }
        }
    }
    #[cfg(target_os = "windows")]
    {
        IpcEndpoint::Tcp {
            host: "127.0.0.1".to_string(),
            port: DEFAULT_TCP_PORT,
        }
    }
    #[cfg(not(target_os = "windows"))]
    {
        IpcEndpoint::Unix(get_socket_path())
    }
}

pub fn build_overlay_config_slice(config: &PluginConfig) -> OverlayConfigSlice {
    OverlayConfigSlice {
        selected_item_id: Some(config.selected_item_id.clone()),
        currency: config.currency,
        vnd_rate: config.vnd_rate,
        theme: config.theme,
        language: config.language,
        ui_scale: config.ui_scale,
        reduced_fx: config.reduced_fx,
        audio: config.audio.clone(),
        always_show_icon: config.always_show_icon,
        offline_manual_pricing: config.offline_manual_pricing,
        auto_pricing_sync: config.auto_pricing_sync,
        pricing_sync_interval_minutes: config.pricing_sync_interval_minutes,
        show_count_badge: config.show_count_badge,
        fall_distance_px: config.fall_distance_px,
        default_icon_anchor: config.default_icon_anchor,
        window_icon_offsets: config.window_icon_offsets.clone(),
        hidden_icons: config.hidden_icons.clone(),
        components: config.components.clone(),
        quota_scope: config.quota_scope,
        rain_scope: config.rain_scope,
        daily_reset_overlay_at_midnight: config.daily_reset_overlay_at_midnight,
    }
}

pub fn send_overlay_event(
    event: &OverlayEvent,
    endpoint_override: Option<&IpcEndpoint>,
    timeout_ms: u64,
) -> bool {
    let default_ep;
    let endpoint = match endpoint_override {
        Some(ep) => ep,
        None => {
            default_ep = get_ipc_endpoint();
            &default_ep
        }
    };

    let Ok(mut payload) = serde_json::to_string(event) else {
        return false;
    };
    payload.push('\n');
    let bytes = payload.as_bytes();
    let timeout = Duration::from_millis(timeout_ms);

    match endpoint {
        IpcEndpoint::Tcp { host, port } => {
            let addr_str = format!("{}:{}", host, port);
            let Ok(addr) = addr_str.parse::<SocketAddr>() else {
                return false;
            };
            let Ok(mut stream) = TcpStream::connect_timeout(&addr, timeout) else {
                return false;
            };
            let _ = stream.set_write_timeout(Some(timeout));
            let ok = stream.write_all(bytes).is_ok();
            let _ = stream.flush();
            let _ = stream.shutdown(std::net::Shutdown::Write);
            ok
        }
        IpcEndpoint::Unix(path) => {
            #[cfg(unix)]
            {
                if !path.exists() {
                    return false;
                }
                let Ok(mut stream) = UnixStream::connect(path) else {
                    return false;
                };
                let _ = stream.set_write_timeout(Some(timeout));
                stream.write_all(bytes).is_ok()
            }
            #[cfg(not(unix))]
            {
                let _ = path;
                false
            }
        }
    }
}

pub fn is_overlay_running(endpoint_override: Option<&IpcEndpoint>) -> bool {
    send_overlay_event(&OverlayEvent::Ping, endpoint_override, 500)
}

pub enum IpcServer {
    Tcp {
        listener: TcpListener,
        port: u16,
    },
    #[cfg(unix)]
    Unix {
        listener: UnixListener,
        path: PathBuf,
    },
}

impl IpcServer {
    pub fn bind(endpoint: &IpcEndpoint) -> std::io::Result<Self> {
        match endpoint {
            IpcEndpoint::Tcp { host, port } => {
                let listener = TcpListener::bind((host.as_str(), *port))?;
                let actual_port = listener.local_addr()?.port();
                listener.set_nonblocking(true)?;
                Ok(Self::Tcp {
                    listener,
                    port: actual_port,
                })
            }
            IpcEndpoint::Unix(path) => {
                #[cfg(unix)]
                {
                    if path.exists() {
                        let _ = std::fs::remove_file(path);
                    }
                    if let Some(parent) = path.parent() {
                        std::fs::create_dir_all(parent)?;
                    }
                    let listener = UnixListener::bind(path)?;
                    listener.set_nonblocking(true)?;
                    Ok(Self::Unix {
                        listener,
                        path: path.clone(),
                    })
                }
                #[cfg(not(unix))]
                {
                    let _ = path;
                    Err(std::io::Error::new(
                        std::io::ErrorKind::Unsupported,
                        "Unix sockets are not supported on this platform",
                    ))
                }
            }
        }
    }

    pub fn endpoint(&self) -> IpcEndpoint {
        match self {
            Self::Tcp { port, .. } => IpcEndpoint::Tcp {
                host: "127.0.0.1".to_string(),
                port: *port,
            },
            #[cfg(unix)]
            Self::Unix { path, .. } => IpcEndpoint::Unix(path.clone()),
        }
    }

    /// Non-blocking drain of all pending NDJSON events from connected clients.
    pub fn poll_events(&mut self) -> Vec<OverlayEvent> {
        let mut events = Vec::new();
        match self {
            Self::Tcp { listener, .. } => {
                while let Ok((stream, _)) = listener.accept() {
                    let _ = stream.set_nonblocking(false);
                    let _ = stream.set_read_timeout(Some(Duration::from_millis(100)));
                    let reader = BufReader::new(stream);
                    for line in reader.lines().map_while(Result::ok) {
                        let trimmed = line.trim();
                        if trimmed.is_empty() {
                            continue;
                        }
                        if let Ok(ev) = serde_json::from_str::<OverlayEvent>(trimmed) {
                            events.push(ev);
                        }
                    }
                }
            }
            #[cfg(unix)]
            Self::Unix { listener, .. } => {
                while let Ok((stream, _)) = listener.accept() {
                    let _ = stream.set_nonblocking(false);
                    let _ = stream.set_read_timeout(Some(Duration::from_millis(100)));
                    let reader = BufReader::new(stream);
                    for line in reader.lines().map_while(Result::ok) {
                        let trimmed = line.trim();
                        if trimmed.is_empty() {
                            continue;
                        }
                        if let Ok(ev) = serde_json::from_str::<OverlayEvent>(trimmed) {
                            events.push(ev);
                        }
                    }
                }
            }
        }
        events
    }
}

impl Drop for IpcServer {
    fn drop(&mut self) {
        #[cfg(unix)]
        if let Self::Unix { path, .. } = self {
            let _ = std::fs::remove_file(path);
        }
    }
}
