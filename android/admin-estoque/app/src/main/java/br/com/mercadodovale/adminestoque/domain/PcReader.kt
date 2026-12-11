package br.com.mercadodovale.adminestoque.domain

// 0.17.0 (leitor-pc-app-v1, API v1.2.1113): o celular lê a etiqueta com o leitor do Google (o mesmo do "Movimentar estoque")
// e manda IMEI 1, IMEI 2, serial e EAN para a tela do MdV aberta no PC (POST /admin/leitor-pc/etiqueta), cada um no seu campo.
enum class PcReaderRole(val key: String, val label: String) {
    IMEI1("imei1", "IMEI 1"),
    IMEI2("imei2", "IMEI 2"),
    SERIAL("serial", "Serial"),
    EAN("ean", "EAN"),
}

object PcReaderRules {
    private val printable = Regex("^[\\x20-\\x7E]{1,80}$")

    fun isValidImei(value: String): Boolean {
        if (!Regex("^\\d{15}$").matches(value)) return false
        var sum = 0
        value.reversed().forEachIndexed { i, c ->
            var d = c - '0'
            if (i % 2 == 1) { d *= 2; if (d > 9) d -= 9 }
            sum += d
        }
        return sum % 10 == 0
    }

    fun isValidGtin(value: String): Boolean {
        if (!Regex("^(\\d{8}|\\d{12}|\\d{13}|\\d{14})$").matches(value)) return false
        val digits = value.map { it - '0' }
        val body = digits.dropLast(1).reversed()
        val sum = body.mapIndexed { i, d -> if (i % 2 == 0) d * 3 else d }.sum()
        return (10 - sum % 10) % 10 == digits.last()
    }

    fun isSendable(value: String) = printable.matches(value)

    /** Valor lido por código de barras: em que campo cai, dado o que já foi preenchido. null = não usa. */
    fun roleFor(raw: String, filled: Map<PcReaderRole, String>): PcReaderRole? {
        val value = raw.trim()
        if (value.isEmpty() || !isSendable(value)) return null
        if (filled.values.any { it.equals(value, ignoreCase = true) }) return null
        if (isValidImei(value)) {
            return when {
                filled[PcReaderRole.IMEI1].isNullOrBlank() -> PcReaderRole.IMEI1
                filled[PcReaderRole.IMEI2].isNullOrBlank() -> PcReaderRole.IMEI2
                else -> null
            }
        }
        if (isValidGtin(value)) return if (filled[PcReaderRole.EAN].isNullOrBlank()) PcReaderRole.EAN else null
        // Link/QR com espaço ou muito longo não é serial; serial: letras e números (às vezes com - /)
        if (Regex("^[A-Za-z0-9][A-Za-z0-9\\-/]{4,29}$").matches(value) && value.any { it.isLetter() } || Regex("^\\d{6,12}$").matches(value)) {
            return if (filled[PcReaderRole.SERIAL].isNullOrBlank()) PcReaderRole.SERIAL else null
        }
        return null
    }

    /** Junta leituras de código de barras (valem mais) na ordem em que vieram. */
    fun fillFromBarcodes(values: List<String>, start: Map<PcReaderRole, String> = emptyMap()): Map<PcReaderRole, String> {
        val out = start.toMutableMap()
        values.forEach { v -> roleFor(v, out)?.let { out[it] = v.trim() } }
        return out
    }

    private fun ocrDigits(token: String) = token
        .replace('O', '0').replace('o', '0').replace('D', '0').replace('Q', '0')
        .replace('I', '1').replace('l', '1').replace('|', '1').replace('i', '1')
        .replace('S', '5').replace('s', '5').replace('B', '8').replace('Z', '2').replace('z', '2')
        .replace('G', '6').replace('g', '9')

    /** Texto da etiqueta (OCR): acha IMEI 1/IMEI 2 pelos rótulos, serial (S/N) e EAN. Só preenche o que está vazio. */
    fun fillFromText(text: String, start: Map<PcReaderRole, String> = emptyMap()): Map<PcReaderRole, String> {
        val out = start.toMutableMap()
        val lines = text.lines().map { it.trim() }.filter { it.isNotEmpty() }
        val imeis = mutableListOf<Pair<Int?, String>>() // (1, 2 ou null pelo rótulo) → número
        lines.forEachIndexed { index, line ->
            val upper = line.uppercase()
            val slot = when {
                Regex("IMEI\\s*\\(?\\s*(SIM)?\\s*2|IMEI\\s*-?\\s*2|IMEI2").containsMatchIn(upper) -> 2
                Regex("IMEI\\s*\\(?\\s*(SIM)?\\s*1|IMEI\\s*-?\\s*1|IMEI1").containsMatchIn(upper) -> 1
                else -> null
            }
            val hasNumber = Regex("\\d{6}").containsMatchIn(ocrDigits(line).replace(" ", ""))
            // rótulo numa linha e o número na de baixo
            val candidates = if (slot != null && !hasNumber) listOfNotNull(line, lines.getOrNull(index + 1)) else listOf(line)
            candidates.forEach { source ->
                // grupos de dígitos (OCR troca letra por número e separa em blocos)
                val cleaned = Regex("[0-9OoDQIl|iSsBZzGg][0-9OoDQIl|iSsBZzGg\\s\\-]{13,24}").findAll(source)
                cleaned.forEach { m ->
                    val digits = ocrDigits(m.value).replace(Regex("[\\s\\-]"), "")
                    Regex("\\d{15}").findAll(digits).map { it.value }.filter { isValidImei(it) }.forEach { imei ->
                        if (imeis.none { it.second == imei }) imeis += slot to imei
                    }
                }
            }
        }
        val byOne = imeis.firstOrNull { it.first == 1 }?.second
        val byTwo = imeis.firstOrNull { it.first == 2 && it.second != byOne }?.second
        val rest = imeis.map { it.second }.filter { it != byOne && it != byTwo }.distinct()
        val ordered = listOfNotNull(byOne) + listOfNotNull(byTwo)
        val queue = (if (byOne == null && byTwo != null) rest + ordered else ordered + rest).distinct()
        val existing = setOfNotNull(out[PcReaderRole.IMEI1], out[PcReaderRole.IMEI2])
        val free = queue.filter { it !in existing }.toMutableList()
        if (out[PcReaderRole.IMEI1].isNullOrBlank()) {
            val pick = byOne?.takeIf { it in free } ?: free.firstOrNull { it != byTwo } ?: free.firstOrNull()
            pick?.let { out[PcReaderRole.IMEI1] = it; free.remove(it) }
        }
        if (out[PcReaderRole.IMEI2].isNullOrBlank()) {
            val pick = byTwo?.takeIf { it in free } ?: free.firstOrNull()
            pick?.let { out[PcReaderRole.IMEI2] = it; free.remove(it) }
        }
        if (out[PcReaderRole.SERIAL].isNullOrBlank()) {
            lines.forEachIndexed { index, line ->
                if (!out[PcReaderRole.SERIAL].isNullOrBlank()) return@forEachIndexed
                val m = Regex("(?i)(?:S/N|SN|SERIAL(?:\\s*NO\\.?)?|N[º°o]?\\s*DE\\s*S[EÉ]RIE)\\s*[:.#]?\\s*([A-Z0-9][A-Z0-9\\-]{4,29})").find(line)
                val value = m?.groupValues?.get(1)
                    ?: if (Regex("(?i)^(S/N|SN|SERIAL|N[º°o]?\\s*DE\\s*S[EÉ]RIE)\\s*[:.]?$").matches(line)) lines.getOrNull(index + 1)?.trim() else null
                value?.takeIf { v -> isSendable(v) && v.any { it.isDigit() } && !isValidImei(v) }?.let { out[PcReaderRole.SERIAL] = it.uppercase() }
            }
        }
        if (out[PcReaderRole.EAN].isNullOrBlank()) {
            Regex("(?<!\\d)(\\d{13}|\\d{8})(?!\\d)").findAll(text.replace(Regex("(?<=\\d) (?=\\d)"), ""))
                .map { it.value }.firstOrNull { isValidGtin(it) && it !in out.values }
                ?.let { out[PcReaderRole.EAN] = it }
        }
        return out
    }

    /** Corpo do POST /admin/leitor-pc/etiqueta. */
    fun payload(values: Map<PcReaderRole, String>): Map<String, String> =
        PcReaderRole.entries.mapNotNull { r -> values[r]?.trim()?.takeIf { it.isNotEmpty() }?.let { r.key to it } }.toMap()

    fun missing(values: Map<PcReaderRole, String>): List<PcReaderRole> =
        PcReaderRole.entries.filter { values[it].isNullOrBlank() }
}
