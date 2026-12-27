# Dependency audit exceptions

## CVE-2026-137940 in Pillow 13.0.0

**Review by:** 2027-01-27

Pillow's advisory is for integer divide/modulo overflow in `ImageMath` on a mode-I image. Ahoya does not import or call `ImageMath`, and the media endpoint accepts only JPEG, PNG, and WebP after inspecting the decoded format; TIFF uploads are rejected. The reported operation is therefore not reachable from the upload flow. CI ignores only this identifier while continuing to fail on all other audited vulnerabilities. Remove the exception when Pillow publishes a fixed release and update the pin.
