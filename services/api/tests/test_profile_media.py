import io
from typing import Any
from unittest.mock import MagicMock, patch

import pytest
from fastapi import HTTPException
from PIL import Image
from starlette.requests import Request

from app.config import Settings
from app.profiles.media import (
    _configured,
    _delete,
    _get,
    _normalize_image,
    _put,
    _read_limited,
)


def make_settings(**overrides: Any) -> Settings:
    values: dict[str, Any] = {
        "mongodb_uri": "mongodb://localhost/ahoya",
        "krawl_hmac_secret": "x" * 32,
    }
    values.update(overrides)
    return Settings(**values)


def make_image(image_format: str = "PNG") -> bytes:
    image = Image.new("RGB", (8, 8), color="red")
    output = io.BytesIO()
    image.save(output, format=image_format)
    return output.getvalue()


def make_request(chunks: list[bytes], headers: list[tuple[bytes, bytes]] | None = None) -> Request:
    remaining = iter([*chunks, b""])

    async def receive() -> dict[str, object]:
        body = next(remaining)
        return {"type": "http.request", "body": body, "more_body": bool(body)}

    scope = {
        "type": "http",
        "method": "PUT",
        "path": "/media",
        "headers": headers or [],
        "query_string": b"",
    }
    return Request(scope, receive)


def test_media_configuration_needs_both_credentials() -> None:
    assert not _configured(make_settings())
    assert _configured(
        make_settings(
            r2_account_id="a" * 32,
            r2_bucket_name="ahoya-media",
            r2_access_key_id="access",
            r2_secret_access_key="secret",
        )
    )


def test_r2_helpers_use_private_bucket_client() -> None:
    settings = make_settings(
        r2_account_id="a" * 32,
        r2_bucket_name="ahoya-media",
        r2_access_key_id="access",
        r2_secret_access_key="secret",
    )
    client = MagicMock()
    client.get_object.return_value = {"Body": MagicMock(read=MagicMock(return_value=b"data"))}
    with patch("app.profiles.media.boto3.client", return_value=client) as client_factory:
        _put(settings, "profiles/user/avatar/file.webp", b"image")
        assert _get(settings, "profiles/user/avatar/file.webp") == b"data"
        _delete(settings, "profiles/user/avatar/file.webp")
    assert client_factory.call_args.kwargs["endpoint_url"] == (
        f"https://{'a' * 32}.r2.cloudflarestorage.com"
    )
    client.put_object.assert_called_once()
    client.delete_object.assert_called_once()
    assert client.close.call_count == 3


def test_normalize_image_reencodes_supported_image_as_webp() -> None:
    normalized = _normalize_image(make_image())
    with Image.open(io.BytesIO(normalized)) as result:
        assert result.format == "WEBP"
        assert result.size == (8, 8)


def test_normalize_image_rejects_unsupported_or_invalid_content() -> None:
    with pytest.raises(HTTPException) as unsupported:
        _normalize_image(make_image("GIF"))
    assert unsupported.value.status_code == 415
    with pytest.raises(HTTPException) as invalid:
        _normalize_image(b"not an image")
    assert invalid.value.status_code == 415


@pytest.mark.asyncio
async def test_read_limited_checks_declared_and_streamed_size() -> None:
    request = make_request([b"abc"])
    assert await _read_limited(request, 3) == b"abc"

    request = make_request([b"abc"], [(b"content-length", b"4")])
    with pytest.raises(HTTPException) as too_large:
        await _read_limited(request, 3)
    assert too_large.value.status_code == 413

    request = make_request([b"ab", b"cd"])
    with pytest.raises(HTTPException) as streamed_too_large:
        await _read_limited(request, 3)
    assert streamed_too_large.value.status_code == 413

    request = make_request([b""])
    with pytest.raises(HTTPException) as empty:
        await _read_limited(request, 3)
    assert empty.value.status_code == 400

    request = make_request([b"abc"], [(b"content-length", b"oops")])
    with pytest.raises(HTTPException) as invalid_length:
        await _read_limited(request, 3)
    assert invalid_length.value.status_code == 400
