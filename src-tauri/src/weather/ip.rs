use std::time::Duration;

use reqwest::Client;
use serde::Deserialize;

use super::{
    china, coordinates,
    net::{client, direct_client, response},
    reverse::{language_tag, named_location},
    WeatherCity,
};

const PCONLINE: &str = "https://whois.pconline.com.cn/ipJson.jsp?json=true";
const IPIP: &str = "https://myip.ipip.net/";
const IP_SB: &str = "https://api.ip.sb/geoip";
const IPWHO: &str = "https://ipwho.is/";

#[derive(Default, Deserialize)]
#[serde(default, rename_all = "camelCase")]
struct Pconline {
    pro: String,
    city: String,
    city_code: String,
    region_code: String,
}

fn parse_pconline(data: &[u8]) -> Option<WeatherCity> {
    let parse = |body: &str| {
        let info: Pconline = serde_json::from_str(body).ok()?;
        china::from_ip(&info.pro, &info.city, &info.city_code, &info.region_code)
    };
    encoding_rs::GBK
        .decode_without_bom_handling_and_without_replacement(data)
        .and_then(|body| parse(&body))
        .or_else(|| parse(std::str::from_utf8(data).ok()?))
}

fn parse_ipip(data: &[u8]) -> Option<WeatherCity> {
    let body = std::str::from_utf8(data).ok()?.trim();
    let (_, area) = body
        .split_once("来自于：")
        .or_else(|| body.split_once("来自于:"))?;
    let mut parts = area.split_whitespace();
    if parts.next()? != "中国" {
        return None;
    }
    let province = parts.next()?;
    china::from_ip(province, parts.next().unwrap_or_default(), "", "")
}

async fn domestic(
    http: &Client,
    url: &str,
    parse: fn(&[u8]) -> Option<WeatherCity>,
) -> Option<WeatherCity> {
    let data = response(http.get(url)).await.ok()?;
    parse(&data)
}

#[derive(Deserialize)]
struct GlobalLocation {
    success: Option<bool>,
    city: Option<String>,
    region: Option<String>,
    country: Option<String>,
    country_code: Option<String>,
    latitude: f64,
    longitude: f64,
}

fn parse_global(data: &[u8], language: &str) -> Option<WeatherCity> {
    let info: GlobalLocation = serde_json::from_slice(data).ok()?;
    coordinates(info.latitude, info.longitude).ok()?;
    if info.success == Some(false) {
        return None;
    }
    if info.country_code.as_deref() == Some("CN") {
        if let Some(location) = china::reverse(info.latitude, info.longitude) {
            return Some(location);
        }
    }
    named_location(
        [
            info.city.as_deref(),
            info.region.as_deref(),
            info.country.as_deref(),
        ],
        info.latitude,
        info.longitude,
        language,
    )
}

async fn global(request: reqwest::RequestBuilder, language: &str) -> Option<WeatherCity> {
    let bytes = response(request.timeout(Duration::from_secs(6)))
        .await
        .ok()?;
    parse_global(&bytes, language)
}

pub(super) async fn find(language: &str) -> Result<WeatherCity, String> {
    if let Ok(direct) = direct_client() {
        if let Some(location) = domestic(&direct, PCONLINE, parse_pconline).await {
            return Ok(location);
        }
        if let Some(location) = domestic(&direct, IPIP, parse_ipip).await {
            return Ok(location);
        }
    }
    let proxy = client()?;
    if let Some(location) = global(proxy.get(IP_SB), language).await {
        return Ok(location);
    }
    let mut url = reqwest::Url::parse(IPWHO).map_err(|error| error.to_string())?;
    url.query_pairs_mut()
        .append_pair("lang", language_tag(language));
    global(proxy.get(url), language)
        .await
        .ok_or_else(|| "No location service returned a usable city.".into())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn pconline_decodes_gbk_and_resolves_the_city_and_district_codes() {
        let (data, _, errors) = encoding_rs::GBK.encode(
            "\n{\"pro\":\"北京市\",\"city\":\"北京市\",\"cityCode\":\"110000\",\"regionCode\":\"110105\"}\n",
        );
        assert!(!errors);
        assert!(std::str::from_utf8(&data).is_err());
        let city = parse_pconline(&data).unwrap();
        assert_eq!(city.name, "朝阳区 · 北京市");
        assert!((city.longitude - 116.437).abs() < 0.01);
        assert!(parse_pconline(br#"{"pro":"United States","cityCode":"440300"}"#).is_none());
        let city = parse_pconline(
            r#"{"pro":"广东省","city":"东莞市","cityCode":"441900","regionCode":"0"}"#.as_bytes(),
        )
        .unwrap();
        assert_eq!(city.name, "东莞市 · 广东省");
    }

    #[test]
    fn ipip_uses_the_reported_mainland_city() {
        let city =
            parse_ipip("当前 IP：203.0.113.1  来自于：中国 广东 珠海  移动\n".as_bytes()).unwrap();
        assert_eq!(city.name, "珠海市 · 广东省");
        assert!(
            parse_ipip("当前 IP：203.0.113.1  来自于：美国 加利福尼亚州  洛杉矶".as_bytes())
                .is_none()
        );
        assert!(parse_ipip("当前 IP：203.0.113.1  来自于：中国 广东 移动".as_bytes()).is_none());
    }

    #[test]
    fn reads_both_global_schemas_and_discards_bad_data() {
        let data = br#"{"city":"Los Angeles","region":"California","country":"United States","country_code":"US","latitude":34.0544,"longitude":-118.244}"#;
        assert_eq!(
            parse_global(data, "en").unwrap().name,
            "Los Angeles · California · United States"
        );
        let data =
            br#"{"success":false,"city":"Los Angeles","latitude":34.0544,"longitude":-118.244}"#;
        assert!(parse_global(data, "en").is_none());
        assert!(parse_global(br#"{"city":"Invalid","latitude":99,"longitude":0}"#, "en").is_none());
    }

    #[tokio::test]
    #[ignore = "live third-party requests for Windows smoke testing"]
    async fn live_ip_providers() {
        let direct = direct_client().unwrap();
        for (url, parse) in [
            (PCONLINE, parse_pconline as fn(&[u8]) -> Option<WeatherCity>),
            (IPIP, parse_ipip),
        ] {
            let start = std::time::Instant::now();
            let location = domestic(&direct, url, parse).await;
            eprintln!("{url}: {}ms, {location:?}", start.elapsed().as_millis());
        }
        let start = std::time::Instant::now();
        eprintln!(
            "silent chain: {:?} ({}ms)",
            find("zh").await,
            start.elapsed().as_millis()
        );
    }
}
