// Checks a libFuzzer dictionary before it is handed to the fuzzer. libFuzzer
// stops at the first line it cannot parse, and Jazzer.js then exits 0, so a
// bad dictionary would otherwise look like a clean run that fuzzed nothing.
//
// The syntax libFuzzer accepts (FuzzerUtil.cpp, ParseDictionaryFile): blank
// lines, # comments, and entries of the form  name="value"  or  "value". Inside
// the quotes only \\, \" and \xHH are escapes; any other backslash is an error.
// So a literal backslash is written \\ (or \x5c), never left bare. Every other
// byte inside the quotes must be printable ASCII or whitespace (isprint or
// isspace in the C locale), so a raw UTF-8 letter is rejected: write it as \xHH
// bytes. An empty file is rejected too, and so is an empty value: it gives the
// mutator nothing.
//
// The input is bytes, not a decoded string, so a multibyte character is seen
// byte by byte, as libFuzzer sees it.
const ENTRY = /^(?:[^\s"=#][^"=]*=)?"(?:[^"\\]|\\\\|\\"|\\x[0-9a-fA-F]{2})+"$/;
// A byte isprint() or isspace() accepts in the C locale.
const OK_BYTES = /^[\x20-\x7e\t\n\v\f\r]*$/;

/**
 * Returns one `{ line, text }` per line libFuzzer would reject (1-based).
 * `source` is a Buffer (or Uint8Array) of the file; a string is accepted too.
 */
export function dictErrors(source) {
  const bytes = typeof source === 'string' ? Buffer.from(source, 'utf8') : Buffer.from(source);
  if (bytes.length === 0) return [{ line: 1, text: '(empty dictionary file)' }];
  const errors = [];
  // latin1 maps each byte to one code unit, so every check below is per byte.
  bytes
    .toString('latin1')
    .split(/\r?\n/)
    .forEach((raw, index) => {
      // Trim ASCII whitespace only: String.trim would also eat byte 0xA0.
      const text = raw.replace(/^[ \t\v\f\r]+|[ \t\v\f\r]+$/g, '');
      if (text === '' || text.startsWith('#')) return;
      // libFuzzer skips everything before the first quote (the label) and checks
      // bytes only between the opening and closing quote.
      const value = text.slice(text.indexOf('"') + 1, -1);
      if (!ENTRY.test(text) || !OK_BYTES.test(value)) {
        errors.push({ line: index + 1, text: Buffer.from(text, 'latin1').toString('utf8') });
      }
    });
  return errors;
}
