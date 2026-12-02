const ESC: u8 = 0x1b;
const MAX_TAIL_BYTES: usize = 4096;

#[derive(Clone, Copy, Default)]
enum EscapeSequence {
    #[default]
    Ground,
    Escape,
    Intermediate,
    Csi,
    Osc,
    DcsHead,
    DcsBody,
    OtherString,
}

#[derive(Default)]
pub struct PendingEscapeTail {
    state: EscapeSequence,
    bytes: Vec<u8>,
    overflowed: bool,
}

impl PendingEscapeTail {
    pub fn feed(&mut self, mut input: &[u8]) {
        use EscapeSequence::*;
        while !input.is_empty() {
            if matches!(self.state, Ground) {
                let Some(escape) = input.iter().position(|&byte| byte == ESC) else {
                    break;
                };
                input = &input[escape..];
            }
            let byte = input[0];
            input = &input[1..];
            let state = match (self.state, byte) {
                (_, ESC) => {
                    self.bytes.clear();
                    self.overflowed = false;
                    Escape
                }
                (_, 0x18 | 0x1a) | (Osc, 0x07) => Ground,
                (Escape, b'[') => Csi,
                (Escape, b']') => Osc,
                (Escape, b'P') => DcsHead,
                (DcsHead, 0x40..=0x7e) => DcsBody,
                (DcsBody, 0x9c) => Ground,
                (Escape, b'X' | b'^' | b'_') => OtherString,
                (Escape, 0x20..=0x2f) => Intermediate,
                (Escape | Intermediate, 0x30..=0x7e) | (Csi, 0x40..=0x7e) => Ground,
                (state, _) => state,
            };
            self.state = state;
            if matches!(state, Ground) {
                self.bytes.clear();
                self.overflowed = false;
            } else if byte == ESC
                || matches!(state, Osc) && byte >= 0x20
                || matches!(state, DcsBody) && byte != 0x7f
                || (0x20..=0x7e).contains(&byte)
            {
                // C0 controls have already affected the snapshot and must not execute again.
                if self.bytes.len() == MAX_TAIL_BYTES {
                    self.overflowed = true;
                } else {
                    self.bytes.push(byte);
                }
            }
        }
    }

    pub fn snapshot(&self) -> Option<String> {
        use EscapeSequence::*;
        if matches!(self.state, Ground) {
            return None;
        }
        if !self.overflowed {
            // The PTY decoder exports an incomplete trailing UTF-8 code point separately.
            let end = (1..=self.bytes.len().min(3))
                .find_map(|length| {
                    let start = self.bytes.len() - length;
                    std::str::from_utf8(&self.bytes[start..])
                        .is_err_and(|error| error.error_len().is_none())
                        .then_some(start)
                })
                .unwrap_or(self.bytes.len());
            if let Ok(text) = std::str::from_utf8(&self.bytes[..end]) {
                return Some(text.to_owned());
            }
        }
        // Keep the restored parser discarding through this sequence's terminator.
        Some(
            match self.state {
                Csi => "\x1b[0<",
                Osc => "\x1b]x;",
                DcsHead | DcsBody => "\x1bP0<",
                OtherString => "\x1bX",
                Intermediate => "\x1b   ",
                Escape | Ground => "\x1b",
            }
            .to_owned(),
        )
    }
}
