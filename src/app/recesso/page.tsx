import styles from "./recesso.module.css";

export const metadata = {
  title: "Recesso de fim de ano | CredCompras",
  description: "A equipe CredMaisPay está em recesso até 27 de dezembro de 2026. Feliz Natal!",
  robots: { index: false, follow: false },
};

export default function RecessoPage() {
  return (
    <main className={styles.page}>
      <div className={styles.snow} aria-hidden="true">✦　·　✧　　 ·　✦　　　·　✧　·　✦</div>
      <div className={styles.santa} aria-hidden="true">🎅</div>
      <section className={styles.card} aria-labelledby="recesso-title">
        <div className={styles.brand}><span className={styles.brandMark}>C</span> CredCompras</div>
        <div className={styles.eyebrow}><span /> AVISO DE FIM DE ANO</div>
        <h1 id="recesso-title">Um breve descanso<br />para celebrar.</h1>
        <p className={styles.message}>Estamos em recesso até <strong>27 de dezembro</strong>. Voltamos em breve para atender você.</p>
        <div className={styles.rule} />
        <p className={styles.greeting}>Desejamos a você e à sua família um</p>
        <p className={styles.christmas}>Feliz Natal <span aria-hidden="true">✦</span></p>
        <p className={styles.signature}>Com carinho, equipe CredMaisPay</p>
      </section>
      <p className={styles.footer}>Obrigado por estar com a gente este ano.</p>
    </main>
  );
}
