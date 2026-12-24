import LocalAuthentication
import SwiftUI

/// Shown at the top while Light Spark is locked. Unlock checks it's the
/// iPhone's owner (Face ID, Touch ID or the passcode) and then opens the desk.
struct LockedBar: View {
    @EnvironmentObject var client: RemoteClient
    @State private var checking = false
    @State private var problem: String?

    var body: some View {
        HStack(spacing: 12) {
            Image(systemName: "lock.fill")
            VStack(alignment: .leading, spacing: 1) {
                Text("Console locked").font(.subheadline.weight(.semibold))
                Text(problem ?? "Go, Back and Blackout still work")
                    .font(.caption)
                    .fixedSize(horizontal: false, vertical: true)
            }
            Spacer(minLength: 8)
            Button("Unlock") { Task { await unlock() } }
                .buttonStyle(.bordered)
                .tint(.white)
                .disabled(checking || client.status != .live)
        }
        .foregroundColor(.white)
        .padding(.horizontal)
        .padding(.vertical, 8)
        .frame(maxWidth: .infinity)
        .background(Color(red: 0.62, green: 0.13, blue: 0.13).ignoresSafeArea(edges: .top))
    }

    private func unlock() async {
        checking = true
        defer { checking = false }
        problem = nil
        do {
            // A new one each time, or an earlier yes would count again.
            guard try await LAContext().evaluatePolicy(.deviceOwnerAuthentication, localizedReason: "Unlock Light Spark") else { return }
            Haptic.success()
            client.send(["type": "unlock"])
        } catch let error as LAError where error.code == .passcodeNotSet {
            problem = "Set a passcode on this iPhone first"
        } catch let error as LAError where [.userCancel, .appCancel, .systemCancel].contains(error.code) {
            // Changed their mind: nothing to say.
        } catch {
            Haptic.error()
            problem = "That didn't work. Try again"
        }
    }
}

private struct OffWhileLocked: ViewModifier {
    @EnvironmentObject var client: RemoteClient
    func body(content: Content) -> some View { content.disabled(client.state.locked) }
}

extension View {
    /// Greyed out while Light Spark is locked.
    func offWhileLocked() -> some View { modifier(OffWhileLocked()) }
}
