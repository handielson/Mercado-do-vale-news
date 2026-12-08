package br.com.mercadodovale.adminestoque.domain

import br.com.mercadodovale.adminestoque.data.ApiConfig
import org.json.JSONArray
import org.json.JSONObject
import java.text.Normalizer

/**
 * Transferir entre locais (0.15.0): origem → destino → itens, numa tela só.
 *
 * Regras (sem rota nova):
 * - Acessório (sem IMEI): POST /stock-locations/transfers, a mesma transferência do admin web.
 *   O servidor recusa produto com IMEI nessa rota (409) e confere o saldo da origem.
 * - Celular (IMEI): POST /admin/units/transfers com um IMEI por chamada, a mesma do web
 *   (Aparelhos → Transferir aparelhos). O MdV é a fonte dos aparelhos (units).
 */

/** Produto guardado no local de origem (GET /stock-locations/locations/:id/contents). */
data class LocationStockItem(
    val productId: String,
    val name: String,
    val sku: String,
    val ean: String,
    val imageUrl: String?,
    val quantity: Int,
    val available: Int,
) {
    companion object {
        fun parseContents(body: String): List<LocationStockItem> {
            val array = JSONArray(body)
            return buildList(array.length()) {
                for (index in 0 until array.length()) {
                    val json = array.getJSONObject(index)
                    val quantity = json.optDouble("quantity", 0.0).toInt()
                    val reserved = json.optDouble("reserved_quantity", 0.0).toInt()
                    add(
                        LocationStockItem(
                            productId = json.optString("product_id"),
                            name = json.optString("product_name", "Produto sem nome"),
                            sku = json.cleanString("sku"),
                            ean = json.cleanString("ean"),
                            imageUrl = json.cleanString("product_image").takeIf(String::isNotBlank)?.let(::absoluteUrl),
                            quantity = quantity,
                            available = json.optDouble("available", (quantity - reserved).toDouble()).toInt(),
                        ),
                    )
                }
            }
        }
    }
}

/** Aparelho achado pelo IMEI ou serial (GET /units/by-identifier/:q). */
data class SerializedUnit(
    val id: String,
    val productId: String,
    val productName: String,
    val productSku: String,
    val imei1: String,
    val imei2: String,
    val serial: String,
    val status: String,
    val depositId: String,
    val locationId: String,
) {
    val movable: Boolean get() = status == "available" || status == "reserved"

    companion object {
        fun parseList(body: String): List<SerializedUnit> {
            val array = JSONArray(body)
            return buildList(array.length()) {
                for (index in 0 until array.length()) {
                    val json = array.getJSONObject(index)
                    add(
                        SerializedUnit(
                            id = json.optString("id"),
                            productId = json.cleanString("product_id"),
                            productName = json.cleanString("product_name").ifBlank { "Aparelho" },
                            productSku = json.cleanString("product_sku"),
                            imei1 = json.cleanString("imei_1").ifBlank { json.cleanString("imei") },
                            imei2 = json.cleanString("imei_2"),
                            serial = json.cleanString("serial"),
                            status = json.cleanString("status"),
                            depositId = json.cleanString("deposit_id"),
                            locationId = json.cleanString("location_id"),
                        ),
                    )
                }
            }
        }
    }
}

enum class TransferLineKind { PRODUCT, UNIT }

enum class TransferLineResult { PENDING, OK, ERROR }

data class TransferCartLine(
    val kind: TransferLineKind,
    val productId: String,
    val name: String,
    val sku: String,
    val imageUrl: String?,
    /** Acessório: quantidade a mover. Celular: sempre 1. */
    val quantity: Int,
    /** Saldo disponível na origem (acessório). */
    val originAvailable: Int,
    /** Saldo atual no destino. */
    val destinationQuantity: Int,
    /** Celular: IMEI/serial bipado (é o que vai para a rota). */
    val identifier: String = "",
    val unitId: String = "",
    /** Celular: local onde o aparelho está agora (pode não ser a origem escolhida). */
    val unitLocationId: String = "",
    val result: TransferLineResult = TransferLineResult.PENDING,
    val message: String = "",
) {
    val key: String get() = if (kind == TransferLineKind.UNIT) "unit|${unitId.ifBlank { identifier }}" else "product|$productId"

    val overBalance: Boolean get() = kind == TransferLineKind.PRODUCT && quantity > originAvailable

    fun outsideOrigin(originLocationId: String): Boolean =
        kind == TransferLineKind.UNIT && unitLocationId.isNotBlank() && unitLocationId != originLocationId

    fun toJson(): JSONObject = JSONObject()
        .put("kind", kind.name)
        .put("product_id", productId)
        .put("name", name)
        .put("sku", sku)
        .put("image", imageUrl)
        .put("quantity", quantity)
        .put("origin_available", originAvailable)
        .put("destination_quantity", destinationQuantity)
        .put("identifier", identifier)
        .put("unit_id", unitId)
        .put("unit_location_id", unitLocationId)
        .put("result", result.name)
        .put("message", message)

    companion object {
        fun fromJson(json: JSONObject) = TransferCartLine(
            kind = runCatching { TransferLineKind.valueOf(json.optString("kind")) }.getOrDefault(TransferLineKind.PRODUCT),
            productId = json.optString("product_id"),
            name = json.optString("name"),
            sku = json.optString("sku"),
            imageUrl = json.cleanString("image").takeIf(String::isNotBlank),
            quantity = json.optInt("quantity", 1),
            originAvailable = json.optInt("origin_available", 0),
            destinationQuantity = json.optInt("destination_quantity", 0),
            identifier = json.optString("identifier"),
            unitId = json.optString("unit_id"),
            unitLocationId = json.optString("unit_location_id"),
            result = runCatching { TransferLineResult.valueOf(json.optString("result")) }.getOrDefault(TransferLineResult.PENDING),
            message = json.optString("message"),
        )

        fun listToJson(lines: List<TransferCartLine>): String =
            JSONArray().apply { lines.forEach { put(it.toJson()) } }.toString()

        fun listFromJson(value: String?): List<TransferCartLine> = runCatching {
            val array = JSONArray(value.orEmpty())
            (0 until array.length()).map { fromJson(array.getJSONObject(it)) }
        }.getOrDefault(emptyList())
    }
}

object LocationTransferRules {
    /** IMEI tem 15 dígitos; aceita 14 a 17 para leitores que somam dígito ou omitem o verificador. */
    fun looksLikeImei(code: String): Boolean = code.trim().matches(Regex("\\d{14,17}"))

    fun matchByCode(items: List<LocationStockItem>, code: String): LocationStockItem? {
        val clean = code.trim()
        if (clean.isBlank()) return null
        return items.firstOrNull { it.ean.isNotBlank() && it.ean == clean }
            ?: items.firstOrNull { it.sku.isNotBlank() && it.sku.equals(clean, ignoreCase = true) }
    }

    fun searchByName(items: List<LocationStockItem>, query: String): List<LocationStockItem> {
        val words = normalize(query).split(' ').filter(String::isNotBlank)
        if (words.isEmpty()) return emptyList()
        return items.filter { item ->
            val haystack = normalize("${item.name} ${item.sku} ${item.ean}")
            words.all(haystack::contains)
        }
    }

    /** Soma 1 a cada leitura do mesmo produto; nunca passa do que foi pedido pelo usuário. */
    fun addOne(lines: List<TransferCartLine>, line: TransferCartLine): List<TransferCartLine> {
        val existing = lines.indexOfFirst { it.key == line.key }
        if (existing < 0) return lines + line
        val current = lines[existing]
        if (current.kind == TransferLineKind.UNIT) return lines
        return lines.toMutableList().apply {
            this[existing] = current.copy(quantity = current.quantity + 1, result = TransferLineResult.PENDING, message = "")
        }
    }

    fun totalItems(lines: List<TransferCartLine>): Int =
        lines.sumOf { if (it.kind == TransferLineKind.UNIT) 1 else it.quantity.coerceAtLeast(0) }

    fun blockingProblem(
        originLocationId: String?,
        destinationLocationId: String?,
        lines: List<TransferCartLine>,
    ): String? = when {
        originLocationId.isNullOrBlank() -> "Escolha a origem."
        destinationLocationId.isNullOrBlank() -> "Escolha o destino."
        originLocationId == destinationLocationId -> "Origem e destino precisam ser diferentes."
        lines.isEmpty() -> "Adicione pelo menos um item."
        lines.any { it.kind == TransferLineKind.PRODUCT && it.quantity <= 0 } -> "Há item com quantidade zero."
        lines.any { it.overBalance } -> "Há item acima do saldo da origem."
        else -> null
    }

    fun normalize(value: String): String =
        Normalizer.normalize(value.trim(), Normalizer.Form.NFD)
            .replace(Regex("\\p{M}+"), "")
            .lowercase()
}

/** Histórico das últimas transferências feitas neste celular. */
data class TransferHistoryEntry(
    val atMillis: Long,
    val origin: String,
    val destination: String,
    val okCount: Int,
    val failCount: Int,
    val items: List<String>,
) {
    fun toJson(): JSONObject = JSONObject()
        .put("at", atMillis)
        .put("origin", origin)
        .put("destination", destination)
        .put("ok", okCount)
        .put("fail", failCount)
        .put("items", JSONArray(items))

    companion object {
        const val MAX_ENTRIES = 20

        fun parseList(value: String?): List<TransferHistoryEntry> = runCatching {
            val array = JSONArray(value.orEmpty())
            (0 until array.length()).map { index ->
                val json = array.getJSONObject(index)
                val items = json.optJSONArray("items") ?: JSONArray()
                TransferHistoryEntry(
                    atMillis = json.optLong("at"),
                    origin = json.optString("origin"),
                    destination = json.optString("destination"),
                    okCount = json.optInt("ok"),
                    failCount = json.optInt("fail"),
                    items = (0 until items.length()).map(items::optString),
                )
            }
        }.getOrDefault(emptyList())

        fun prepend(value: String?, entry: TransferHistoryEntry): String =
            JSONArray().apply {
                (listOf(entry) + parseList(value)).take(MAX_ENTRIES).forEach { put(it.toJson()) }
            }.toString()
    }
}

private fun JSONObject.cleanString(key: String): String =
    optString(key).trim().takeUnless { it.isBlank() || it == "null" }.orEmpty()

private fun absoluteUrl(value: String): String = when {
    value.startsWith("https://") || value.startsWith("http://") -> value
    value.startsWith("/") -> "${ApiConfig.baseUrl}$value"
    else -> "${ApiConfig.baseUrl}/$value"
}
