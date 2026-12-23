//! How a search text matches: shared by the library search (database) and the folder search (file names on disk).

use icu_normalizer::{ComposingNormalizerBorrowed, DecomposingNormalizerBorrowed};

/// A search text split into words. Letter case, accents and the order of the words are ignored: "acao rust" finds
/// "Rust em Ação".
pub struct SearchQuery {
    words: Vec<String>,
}

impl SearchQuery {
    pub fn new(text: &str) -> Self {
        Self {
            words: fold(text).split_whitespace().map(str::to_owned).collect(),
        }
    }

    /// Nothing to search for.
    pub fn is_empty(&self) -> bool {
        self.words.is_empty()
    }

    /// Whether `text` contains every word, whole or as part of a longer one.
    pub fn matches(&self, text: &str) -> bool {
        let folded = fold(text);
        self.words.iter().all(|word| folded.contains(word.as_str()))
    }
}

/// `text` in lower case and without accents, whichever way they are written: macOS writes "ã" in file names as "a"
/// followed by a combining tilde. The rest is composed again, so a letter is never found inside another one it is only
/// a part of once decomposed (Japanese "か" in "が", Korean "가" in "각").
fn fold(text: &str) -> String {
    let unaccented: String = DecomposingNormalizerBorrowed::new_nfd()
        .normalize(&text.to_lowercase())
        .chars()
        .filter(|character| !is_combining_accent(*character))
        .collect();
    ComposingNormalizerBorrowed::new_nfc()
        .normalize(&unaccented)
        .into_owned()
}

/// The accents of the Latin, Greek and Cyrillic scripts. Marks of other scripts stay, because there they tell letters
/// apart (Japanese "か" and "が").
fn is_combining_accent(character: char) -> bool {
    ('\u{0300}'..='\u{036F}').contains(&character)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn matches(query: &str, text: &str) -> bool {
        SearchQuery::new(query).matches(text)
    }

    #[test]
    fn ignores_case_and_accents_on_both_sides() {
        for query in ["ação", "AÇÃO", "acao", "Acao"] {
            for text in ["Filme de ação", "FILME DE AÇÃO", "filme de acao"] {
                assert!(matches(query, text), "{query} should find {text}");
            }
        }
        assert!(!matches("ação", "Filme de amor"));
    }

    #[test]
    fn composed_and_decomposed_letters_are_the_same() {
        assert!(matches("a\u{0303}", "\u{00E3}"));
        assert!(matches("が", "か\u{3099}"));
    }

    #[test]
    fn keeps_letters_of_other_scripts_apart() {
        assert!(!matches("か", "が"));
        assert!(!matches("가", "각"));
        assert!(matches("각", "각"));
    }

    #[test]
    fn finds_every_word_in_any_order() {
        assert!(matches("rust async", "Async em Rust"));
        assert!(matches("  ep   10 ", "Ep 10 Finale"));
        assert!(!matches("rust go", "Async em Rust"));
    }

    #[test]
    fn blank_texts_have_nothing_to_search_for() {
        for text in ["", "  ", "\u{0303}"] {
            assert!(SearchQuery::new(text).is_empty());
        }
        assert!(!SearchQuery::new("a").is_empty());
    }
}
