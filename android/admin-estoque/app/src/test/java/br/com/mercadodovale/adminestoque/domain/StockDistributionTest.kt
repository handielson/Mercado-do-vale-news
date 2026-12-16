package br.com.mercadodovale.adminestoque.domain

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class StockDistributionTest {
    private fun src(id: String, name: String, qty: Int) =
        StockLocationContent("p1", "Mouse", "LEY-181F", null, qty, 0, qty, "dep", id, name)

    private val loja = StockLocationBox("loja", "dl", "Estoque Geral", "ESTOQUE-GERAL", null, isDefault = true)
    private val c19 = StockLocationBox("c19", "dd", "Caixa 19", "CAIXA-19", null)
    private val ent = StockLocationBox("ent", "dd", "Entrada / Conferencia", "ENTRADA-CONFERENCIA", null)

    @Test fun origemEhAEntrada() {
        val fontes = listOf(src("c19", "Caixa 19", 2), src("ent", "Entrada / Conferencia", 5))
        assertEquals("ent", StockDistribution.defaultOrigin(fontes)?.locationId)
        assertNull(StockDistribution.defaultOrigin(listOf(src("c19", "Caixa 19", 2), src("c20", "Caixa 20", 1))))
    }

    @Test fun sugereLojaPrimeiroDepoisAsCaixasDoProduto() {
        val fontes = listOf(src("ent", "Entrada / Conferencia", 5), src("c19", "Caixa 19", 2))
        val s = StockDistribution.suggestions(fontes[0], fontes, listOf(ent, c19, loja))
        assertEquals(listOf("loja", "c19"), s.map { it.id })
    }

    @Test fun lojaSemMarcaDePadraoEhOEstoqueGeral() {
        val semMarca = loja.copy(isDefault = false)
        assertEquals("loja", StockDistribution.loja(listOf(c19, semMarca))?.id)
    }

    @Test fun somaNaoPassaDoDisponivel() {
        assertNull(StockDistribution.validate(5, mapOf("loja" to 3, "c19" to 2)))
        assertTrue(StockDistribution.validate(5, mapOf("loja" to 4, "c19" to 2))!!.contains("passa"))
        assertTrue(StockDistribution.validate(5, mapOf("loja" to 0))!!.contains("pelo menos"))
        assertEquals(listOf("loja" to 3), StockDistribution.plan(linkedMapOf("loja" to 3, "c19" to 0)))
    }
}
