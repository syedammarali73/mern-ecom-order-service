import { checkSchema } from "express-validator";

export default checkSchema({
    customerId: {
        in: ["params"],
        isMongoId: {
            errorMessage: "Customer ID must be a valid MongoDB ID.",
        },
    },
    addressId: {
        in: ["params"],
        isMongoId: {
            errorMessage: "Address ID must be a valid MongoDB ID.",
        },
    },
});