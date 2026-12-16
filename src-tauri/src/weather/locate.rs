use std::time::{Duration, Instant};

use tauri::AppHandle;
use tokio::sync::oneshot;
use windows::{
    Devices::Geolocation::{GeolocationAccessStatus, Geolocator, PositionAccuracy},
    Foundation::TimeSpan,
};

use super::{coordinates, diagnostics, ip, reverse, LocatedWeather};

const WINDOWS_LOCATION_BUDGET: Duration = Duration::from_secs(6);

async fn main_thread_value<T: Send + 'static>(
    app: &AppHandle,
    callback: impl FnOnce() -> windows::core::Result<T> + Send + 'static,
) -> Result<T, String> {
    let (sender, receiver) = oneshot::channel();
    app.run_on_main_thread(move || {
        if !sender.is_closed() {
            let _ = sender.send(callback());
        }
    })
    .map_err(|error| format!("Could not start Windows location: {error}"))?;
    receiver
        .await
        .map_err(|error| format!("Could not start Windows location: {error}"))?
        .map_err(|error| format!("Windows location request failed: {error}"))
}

async fn windows_coordinates(app: &AppHandle) -> Result<(f64, f64), String> {
    let access = main_thread_value(app, Geolocator::RequestAccessAsync)
        .await?
        .await
        .map_err(|error| format!("Windows location permission request failed: {error}"))?;
    if access != GeolocationAccessStatus::Allowed {
        return Err("Windows location is disabled or permission was denied.".into());
    }
    let position = main_thread_value(app, || {
        let locator = Geolocator::new()?;
        locator.SetDesiredAccuracy(PositionAccuracy::High)?;
        locator.GetGeopositionAsyncWithAgeAndTimeout(
            TimeSpan {
                Duration: 30 * 10_000_000,
            },
            TimeSpan {
                Duration: 5 * 10_000_000,
            },
        )
    })
    .await?
    .await
    .map_err(|error| format!("Windows location request failed: {error}"))?;
    let point = position
        .Coordinate()
        .and_then(|value| value.Point())
        .and_then(|point| point.Position())
        .map_err(|error| format!("Windows location returned no coordinates: {error}"))?;
    coordinates(point.Latitude, point.Longitude)?;
    Ok((point.Latitude, point.Longitude))
}

pub(super) async fn find(
    app: &AppHandle,
    language: &str,
    silent: bool,
    start: Instant,
) -> Result<LocatedWeather, String> {
    let network = async {
        ip::find(language).await.map(|location| LocatedWeather {
            location,
            source: "ip".into(),
        })
    };
    // RequestAccessAsync can show a consent dialog. Never enter WinRT on a silent check.
    if silent {
        return network.await;
    }
    let windows = async {
        tokio::time::timeout(WINDOWS_LOCATION_BUDGET, windows_coordinates(app))
            .await
            .map_err(|_| "Windows location timed out.".to_string())?
    };
    tokio::pin!(windows, network);
    let (coordinates, completed_network) = tokio::select! {
        position = &mut windows => (position, None),
        location = &mut network => (windows.await, Some(location)),
    };
    match coordinates {
        Ok((lat, lon)) => {
            let location = reverse::find(lat, lon, language).await;
            Ok(LocatedWeather {
                location,
                source: "windows".into(),
            })
        }
        Err(error) => {
            diagnostics::fallback(start, Some(&error));
            match completed_network {
                Some(result) => result,
                None => network.await,
            }
        }
    }
}
