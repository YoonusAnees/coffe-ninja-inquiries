import { registerUser, loginUser, getCurrentUser, listAllCustomers, listAllEmployee, setEmployeeActiveStatus } from "../services/auth.service.mjs";
import { extractRequestToken } from "../middlewares/authenticate.mjs";
import { authCookiesOptions, buildTokenCookie } from "../utils/jwtToken.mjs";
import { revokeToken } from "../utils/token.mjs";
import AppError from "../utils/AppError.mjs";

export const register = async (req, res, next) => {
    try {
        const user = await registerUser(req.body)
        return res.status(201).json({
            success: true,
            Message: "User Registerd Successfully",
            data: user
        });

    } catch (error) {
        return next(error);
    }
}


export const login = async (req, res, next) => {
    try {
        const user = await loginUser(req.body)
        const { token, cookiesOptions } = buildTokenCookie(user);
        res.cookie("token", token, cookiesOptions)
        return res.status(200).json({
            success: true,
            message: "Successfullt Logged In",
            data: user,
        })

    } catch (error) {
        return next(error)
    }
}


export const logout = async (req, res, next) => {
    const token = extractRequestToken(req);
    if (!token) {
        return next(new AppError("No user is looged In", 401));
    }

    await revokeToken(token);
    res.clearCookie("token", authCookiesOptions)

    res.status(200).json({
        success: true,
        message: "User logged out successfully",
    })
}

export const myProfile = async (req, res, next) => {
    try {
        const user = await getCurrentUser(req.user);

        res.set("Cache-Control", "no-store");

        return res.status(200).json({
            success: true,
            message: "Profile Fetched",
            data: { user },
        });
    } catch (error) {
        return next(error);
    }
};


export const getAllCustomer = async (req, res, next) => {
    try {

        const { customers, pagination } = await listAllCustomers(req.query);
        res.set("Cache-Control", "no-store");

        return res.status(200).json({
            success: true,
            message: "Customers Fetched",
            data: { user: customers, pagination },
        });


    } catch (error) {
        return next(error)
    }
}

export const getAllEmployee = async (req, res, next) => {
    try {
        const { employees, pagination } = await listAllEmployee(req.query);
        res.set("Cache-Control", "no-store");

        return res.status(200).json({
            success: true,
            message: "Employees Fetched",
            data: { employees, pagination },
        });
    } catch (error) {
        return next(error);
    }
};

export const updateEmployeeStatus = async (req, res, next) => {
    try {
        const updatedEmployee = await setEmployeeActiveStatus(req.params.id, req.body);

        return res.status(200).json({
            success: true,
            message: updatedEmployee.isActive
                ? "Employee reactivated."
                : "Employee deactivated.",
            data: { employee: updatedEmployee },
        });
    } catch (error) {
        return next(error);
    }
};

