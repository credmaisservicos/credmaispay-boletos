import os, sys, unittest
sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
import decision as d

GOOD = {"count": 1, "detection": 0.95, "width": 200, "height": 220, "sharpness": 120.0, "brightness": 130.0}


def frame(cosine=0.6, spoof=0.95, face=GOOD):
    return {"face": face, "cosine": cosine, "spoof": spoof}


class Decision(unittest.TestCase):
    def test_mesmo_rosto_com_qualidade_e_sem_sinal_de_spoof_e_verificado(self):
        r = d.decide({"face": GOOD}, [frame(0.6), frame(0.55), frame(0.58)])
        self.assertEqual(r["overall"], "verified")
        self.assertEqual(r["thresholds_version"], "uniface-auraface-minifasnet-v1")
        self.assertEqual((r["match"]["state"], r["quality"]["state"], r["antispoof"]["state"]), ("compatible", "ok", "no_signal"))

    def test_rosto_diferente_falha_so_com_qualidade_boa(self):
        self.assertEqual(d.decide({"face": GOOD}, [frame(0.05), frame(0.1)])["overall"], "failed")

    def test_faixa_intermediaria_e_inconclusiva(self):
        r = d.decide({"face": GOOD}, [frame(0.25), frame(0.25)])
        self.assertEqual((r["overall"], r["match"]["state"]), ("inconclusive", "inconclusive"))

    def test_sem_rosto_no_documento_ou_na_selfie_e_inconclusivo(self):
        self.assertEqual(d.decide(None, [frame(), frame()])["overall"], "inconclusive")
        self.assertEqual(d.decide({"face": GOOD}, [{"face": None, "cosine": None, "spoof": None}] * 2)["overall"], "inconclusive")

    def test_qualidade_ruim_nao_vira_divergente(self):
        blurry = {**GOOD, "sharpness": 5.0}
        r = d.decide({"face": GOOD}, [frame(0.05, face=blurry), frame(0.05, face=blurry)])
        self.assertEqual((r["overall"], r["quality"]["state"]), ("inconclusive", "inconclusive"))
        self.assertIn("desfocado", r["quality"]["frames"][0]["reasons"])

    def test_mais_de_um_rosto_na_selfie_invalida_o_quadro(self):
        self.assertEqual(d.quality_of({**GOOD, "count": 2})["reasons"], ["mais_de_um_rosto"])

    def test_um_quadro_ruim_isolado_nao_decide(self):
        r = d.decide({"face": GOOD}, [frame(0.6), frame(0.62), frame(0.0, face={**GOOD, "sharpness": 1.0})])
        self.assertEqual(r["overall"], "verified")

    def test_um_unico_quadro_bom_e_pouca_evidencia(self):
        self.assertEqual(d.decide({"face": GOOD}, [frame(0.6)])["overall"], "inconclusive")

    def test_foto_de_tela_com_rosto_igual_nao_e_verificada(self):
        r = d.decide({"face": GOOD}, [frame(0.7, 0.05), frame(0.7, 0.1)])
        self.assertEqual((r["match"]["state"], r["antispoof"]["state"], r["overall"]), ("compatible", "suspect", "inconclusive"))

    def test_spoof_incerto_deixa_geral_inconclusivo_mesmo_com_rosto_igual(self):
        r = d.decide({"face": GOOD}, [frame(0.7, 0.5), frame(0.7, 0.5)])
        self.assertEqual((r["antispoof"]["state"], r["overall"]), ("inconclusive", "inconclusive"))

    def test_resultado_declara_que_nao_e_prova_de_vida(self):
        self.assertIn("não é prova de vida", d.decide({"face": GOOD}, [frame(), frame()])["antispoof"]["note"])


if __name__ == "__main__":
    unittest.main()
