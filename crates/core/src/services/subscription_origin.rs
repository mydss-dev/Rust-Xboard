//! Preserve only a configured public authority, never an arbitrary request Host.
use crate::error::{AppError, AppResult};
use regex::Regex;
use url::Url;

fn invalid() -> AppError {
    AppError::validation("订阅入口与已配置的公开域名不匹配")
}
fn parse(raw: &str, origin: bool) -> AppResult<Url> {
    if raw.len() > 2048
        || raw.contains(['\\', ',', '@', '#', '?'])
        || raw.chars().any(|c| c.is_whitespace() || c.is_control())
    {
        return Err(invalid());
    }
    let (_, rest) = raw.split_once("://").ok_or_else(invalid)?;
    if rest.starts_with('/') || rest.is_empty() {
        return Err(invalid());
    }
    if origin && rest.split_once('/').is_some_and(|(_, p)| !p.is_empty()) {
        return Err(invalid());
    }
    let url = Url::parse(raw).map_err(|_| invalid())?;
    if !matches!(url.scheme(), "http" | "https")
        || url.host_str().is_none()
        || url.port() == Some(0)
    {
        return Err(invalid());
    }
    Ok(url)
}
pub fn configured(settings: &str, origin: &str) -> AppResult<Option<String>> {
    let candidate = parse(origin, true)?;
    let token = Regex::new(r"\[uuid\]|\[(\d+)-(\d+)\]").unwrap();
    let mut selected = None;
    for entry in settings.split(',').map(str::trim).filter(|x| !x.is_empty()) {
        let base = parse(&token.replace_all(entry, "placeholder"), false)?;
        if candidate.scheme() != base.scheme()
            || candidate.port_or_known_default() != base.port_or_known_default()
        {
            continue;
        }
        let authority = entry
            .split_once("://")
            .ok_or_else(invalid)?
            .1
            .split('/')
            .next()
            .ok_or_else(invalid)?;
        let pattern = authority
            .rsplit_once(':')
            .filter(|(_, p)| p.parse::<u16>().is_ok())
            .map(|(a, _)| a)
            .unwrap_or(authority)
            .trim_end_matches('.')
            .to_ascii_lowercase();
        let mut expr = String::from("^");
        let mut ranges = Vec::new();
        let mut offset = 0;
        for caps in token.captures_iter(&pattern) {
            let m = caps.get(0).unwrap();
            expr.push_str(&regex::escape(&pattern[offset..m.start()]));
            if m.as_str() == "[uuid]" {
                expr.push_str("[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}")
            } else {
                let a = caps[1].parse::<i64>().map_err(|_| invalid())?;
                let b = caps[2].parse::<i64>().map_err(|_| invalid())?;
                ranges.push(a.min(b)..=a.max(b));
                expr.push_str("([0-9]+)");
            }
            offset = m.end();
        }
        expr.push_str(&regex::escape(&pattern[offset..]));
        expr.push('$');
        let check = Regex::new(&expr).map_err(|_| invalid())?;
        if let Some(hit) = check.captures(
            candidate
                .host_str()
                .unwrap_or_default()
                .trim_end_matches('.'),
        ) && ranges.iter().enumerate().all(|(i, r)| {
            hit[i + 1]
                .parse::<i64>()
                .is_ok_and(|n| r.contains(&n) && n.to_string() == hit[i + 1])
        }) {
            selected.get_or_insert_with(|| {
                format!(
                    "{}{}",
                    candidate.origin().ascii_serialization(),
                    base.path().trim_end_matches('/')
                )
            });
        }
    }
    Ok(selected)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn origin_and_bounds() {
        let bases = "https://first.example, https://node[1-4].example/prefix/";
        assert_eq!(
            configured(bases, "https://node4.example")
                .unwrap()
                .as_deref(),
            Some("https://node4.example/prefix")
        );
        for bad in [
            "http://node4.example",
            "https://node5.example",
            "https://node1.example.evil",
            "https://node4.example:8080",
            "https://node2.example/path",
            "https://x@node1.example",
        ] {
            assert!(configured(bases, bad).ok().flatten().is_none())
        }
        assert!(
            configured("https://[uuid].example", "https://a.example")
                .unwrap()
                .is_none()
        );
        assert!(
            configured("https://[2001:db8::1]:8443", "https://[2001:db8::1]:8443")
                .unwrap()
                .is_some()
        );
    }
}
