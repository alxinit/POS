use base64::Engine;

pub fn validate_logo_data_uri(value: &Option<String>) -> Result<(), String> {
    let Some(value) = value else {
        return Ok(());
    };
    if value.len() > 350_000 {
        return Err("El logotipo del ticket supera el tamaño máximo permitido.".to_owned());
    }
    let Some((mime, encoded)) = value.split_once(',') else {
        return Err("El logotipo del ticket no tiene un formato válido.".to_owned());
    };
    if !matches!(
        mime,
        "data:image/png;base64" | "data:image/jpeg;base64" | "data:image/webp;base64"
    ) || encoded.is_empty()
        || encoded.len() % 4 != 0
    {
        return Err("El logotipo debe ser PNG, JPEG o WebP codificado correctamente.".to_owned());
    }

    let padding = encoded
        .as_bytes()
        .iter()
        .rev()
        .take_while(|&&byte| byte == b'=')
        .count();
    let payload = &encoded.as_bytes()[..encoded.len() - padding];
    if padding > 2
        || payload
            .iter()
            .any(|byte| !byte.is_ascii_alphanumeric() && !matches!(*byte, b'+' | b'/'))
    {
        return Err("El logotipo del ticket contiene datos no válidos.".to_owned());
    }

    let image = base64::engine::general_purpose::STANDARD
        .decode(encoded)
        .map_err(|_| "El logotipo del ticket contiene datos no válidos.".to_owned())?;
    if image.len() > 256 * 1024 {
        return Err("El logotipo del ticket supera el tamaño máximo permitido.".to_owned());
    }
    let signature_is_valid = match mime {
        "data:image/png;base64" => {
            image.starts_with(&[0x89, b'P', b'N', b'G', 0x0d, 0x0a, 0x1a, 0x0a])
        }
        "data:image/jpeg;base64" => image.starts_with(&[0xff, 0xd8, 0xff]),
        "data:image/webp;base64" => {
            image.len() >= 12 && &image[..4] == b"RIFF" && &image[8..12] == b"WEBP"
        }
        _ => false,
    };
    if !signature_is_valid {
        return Err("El contenido no coincide con el formato del logotipo.".to_owned());
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::validate_logo_data_uri;

    #[test]
    fn accepts_supported_bounded_base64_image_data() {
        assert!(
            validate_logo_data_uri(&Some("data:image/png;base64,iVBORw0KGgo=".to_owned())).is_ok()
        );
    }

    #[test]
    fn rejects_unsupported_malformed_and_oversized_images() {
        for value in [
            "data:image/svg+xml;base64,PHN2Zz4=".to_owned(),
            "data:image/png;base64,%%%=".to_owned(),
            "data:image/png;base64,SGVsbG8=".to_owned(),
            "data:image/png;base64,AA=A".to_owned(),
            "data:image/png;base64,".to_owned(),
            "x".repeat(350_001),
        ] {
            assert!(validate_logo_data_uri(&Some(value)).is_err());
        }
    }
}
