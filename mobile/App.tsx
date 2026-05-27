import { StatusBar } from "expo-status-bar";
import { StyleSheet, Text, View } from "react-native";

export default function App() {
  return (
    <View style={styles.container}>
      <Text style={styles.title}>Factory GH Real Test</Text>
      <Text style={styles.subtitle}>App do aluno</Text>
      <Text style={styles.modules}>auth, plans, students, payments</Text>
      <StatusBar style="auto" />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    padding: 24,
    backgroundColor: "#ffffff"
  },
  title: {
    color: "#111827",
    fontSize: 30,
    fontWeight: "700"
  },
  subtitle: {
    marginTop: 8,
    color: "#22c55e",
    fontSize: 18
  },
  modules: {
    marginTop: 18,
    color: "#526170",
    textAlign: "center"
  }
});
