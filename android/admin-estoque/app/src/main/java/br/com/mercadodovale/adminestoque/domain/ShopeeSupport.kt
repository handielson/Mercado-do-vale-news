package br.com.mercadodovale.adminestoque.domain

import org.json.JSONArray
import org.json.JSONObject

data class ShopeeProductReview(
    val commentId: Long,
    val orderSn: String,
    val buyerName: String,
    val itemName: String,
    val modelName: String,
    val comment: String,
    val reply: String,
    val rating: Int,
    val createdAt: String,
) {
    val answered: Boolean get() = reply.isNotBlank()

    companion object {
        fun parseList(body: String): List<ShopeeProductReview> {
            val root = JSONObject(body)
            val rows = root.optJSONArray("reviews") ?: JSONArray()
            return buildList {
                for (index in 0 until rows.length()) {
                    val row = rows.optJSONObject(index) ?: continue
                    add(
                        ShopeeProductReview(
                            commentId = row.optLong("comment_id"),
                            orderSn = row.optString("order_sn"),
                            buyerName = row.optString("buyer_name", "Comprador Shopee"),
                            itemName = row.optString("item_name", "Produto"),
                            modelName = row.optString("model_name"),
                            comment = row.optString("comment"),
                            reply = row.optString("reply"),
                            rating = row.optInt("rating").coerceIn(0, 5),
                            createdAt = row.optString("created_at"),
                        ),
                    )
                }
            }
        }
    }
}
